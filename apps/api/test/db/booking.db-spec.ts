import { HttpException, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerStorage } from '@nestjs/throttler';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../../src/app.module.js';
import { AppointmentsService } from '../../src/appointments/appointments.service.js';
import { AppointmentExpiryTask } from '../../src/appointments/appointment-expiry.task.js';
import { addDays, kyivDateOf, kyivToUtc } from '../../src/common/kyiv-time.js';
import { isOverlapViolation } from '../../src/common/prisma-errors.js';
import { PrismaService } from '../../src/prisma/prisma.service.js';
import { ADMIN_KEY } from './setup-env.js';

const HOUR_MS = 3_600_000;

// Дата за п'ять днів: у межах горизонту запису і далі ніж за 72 години.
const DAY = addDays(kyivDateOf(new Date()), 5);
const at = (hours: number, minutes = 0) =>
  kyivToUtc(DAY, hours * 60 + minutes).toISOString();

const noThrottle = {
  increment: () =>
    Promise.resolve({
      totalHits: 1,
      timeToExpire: 0,
      isBlocked: false,
      timeToBlockExpire: 0,
    }),
};

async function createApp(throttle = false): Promise<INestApplication<App>> {
  let builder = Test.createTestingModule({ imports: [AppModule] });
  if (!throttle) {
    builder = builder.overrideProvider(ThrottlerStorage).useValue(noThrottle);
  }
  const app: INestApplication<App> = (
    await builder.compile()
  ).createNestApplication();
  app.useLogger(false);
  await app.init();
  return app;
}

describe('booking on a real PostgreSQL', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let serviceId: string;
  let doctorA: string;
  let doctorB: string;
  let phoneCounter = 0;

  const http = () => request(app.getHttpServer());
  const admin = (req: request.Test) =>
    req.set('Authorization', `Bearer ${ADMIN_KEY}`);

  /** Тіло публічної заявки з унікальним телефоном, щоб не впиратися в ліміт на номер. */
  const booking = (patch: Record<string, unknown> = {}) => ({
    serviceId,
    doctorId: doctorA,
    startsAt: at(10),
    firstName: 'Олена',
    lastName: 'Коваль',
    phone: `+38050${String(++phoneCounter).padStart(7, '0')}`,
    contactChannel: 'PHONE_CALL',
    consent: true,
    ...patch,
  });

  const book = (patch: Record<string, unknown> = {}) =>
    http().post('/appointments').send(booking(patch));

  const slotStarts = async (doctorId?: string): Promise<string[]> => {
    const res = await http()
      .get('/availability')
      .query({ serviceId, from: DAY, to: DAY, ...(doctorId && { doctorId }) })
      .expect(200);
    return (res.body as { slots: { startsAt: string }[] }).slots.map(
      (s) => s.startsAt,
    );
  };

  const addDoctor = async (lastName: string): Promise<string> => {
    const doctor = await prisma.doctor.create({
      data: {
        firstName: 'Тест',
        lastName,
        services: { create: { serviceId } },
        // Щодня 09:00-18:00, щоб тест не залежав від дня тижня.
        workingHours: {
          create: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
            weekday,
            startMinute: 9 * 60,
            endMinute: 18 * 60,
          })),
        },
      },
    });
    return doctor.id;
  };

  beforeAll(async () => {
    app = await createApp();
    prisma = app.get(PrismaService);
    const [{ db }] = await prisma.$queryRaw<
      { db: string }[]
    >`SELECT current_database() AS db`;
    if (!db.endsWith('_test')) {
      throw new Error(`Refusing to truncate non-test database "${db}"`);
    }
  });

  beforeEach(async () => {
    await prisma.$executeRaw`TRUNCATE appointments, schedule_exceptions, working_hours, doctor_services, doctors, services`;
    const service = await prisma.service.create({
      data: { name: 'Консультація', durationMinutes: 60 },
    });
    serviceId = service.id;
    doctorA = await addDoctor('Перший');
    doctorB = await addDoctor('Другий');
  });

  afterAll(async () => {
    await app.close();
  });

  describe('public booking', () => {
    it('creates a PENDING request that reserves the slot for 72 hours', async () => {
      expect(await slotStarts(doctorA)).toContain(at(10));

      const res = await book().expect(201);

      expect(res.body).toMatchObject({
        status: 'PENDING',
        startsAt: at(10),
        endsAt: at(11),
        doctor: { id: doctorA },
        service: { id: serviceId },
      });
      const ttl = Date.parse(res.body.expiresAt as string) - Date.now();
      expect(ttl).toBeGreaterThan(71.9 * HOUR_MS);
      expect(ttl).toBeLessThanOrEqual(72 * HOUR_MS);
      // Контакти пацієнта не повертаються в публічній відповіді.
      expect(res.body).not.toHaveProperty('phone');

      // Година зайнята: зникають усі слоти, що перетинаються з 10:00-11:00.
      const free = await slotStarts(doctorA);
      expect(free).not.toContain(at(9, 30));
      expect(free).not.toContain(at(10));
      expect(free).not.toContain(at(10, 30));
      expect(free).toContain(at(9));
      expect(free).toContain(at(11));
    });

    it('rejects a second request for the same or an overlapping time', async () => {
      await book().expect(201);
      await book().expect(409);
      await book({ startsAt: at(10, 30) }).expect(409);
      await book({ startsAt: at(11) }).expect(201);
    });

    it('lets only one of 20 simultaneous requests take the slot', async () => {
      const results = await Promise.all(
        Array.from({ length: 20 }, () => book().then((r) => r.status)),
      );

      expect(results.filter((s) => s === 201)).toHaveLength(1);
      expect(results.filter((s) => s === 409)).toHaveLength(19);
      expect(
        await prisma.appointment.count({ where: { status: 'PENDING' } }),
      ).toBe(1);
    });

    it('answers every racing request with 201 or 409, never an error', async () => {
      const service = app.get(AppointmentsService);
      // Виклики сервісу без HTTP стартують в одну мить і всі доходять до вставки.
      const outcomes = await Promise.all(
        Array.from({ length: 30 }, () =>
          service.createPublic(booking() as never).then(
            () => 201,
            (e: unknown) => (e instanceof HttpException ? e.getStatus() : 500),
          ),
        ),
      );
      expect(outcomes.filter((s) => s === 201)).toHaveLength(1);
      expect(outcomes.filter((s) => s === 409)).toHaveLength(29);
    });

    it('queues writes for one doctor behind a database lock', async () => {
      // Без черги одночасні вставки чекають одна на одну під час перевірки
      // обмеження, і PostgreSQL розриває їх як deadlock (500 замість 409).
      let release = (): void => {};
      const gate = new Promise<void>((resolve) => (release = resolve));
      let locked = (): void => {};
      const lockTaken = new Promise<void>((resolve) => (locked = resolve));

      const holder = prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${doctorA}, 0))`;
        locked();
        await gate;
      });
      await lockTaken;

      let settled = false;
      const pending = book().then((res) => {
        settled = true;
        return res.status;
      });
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(settled).toBe(false);
      // Інший лікар не чекає.
      await book({ doctorId: doctorB }).expect(201);

      release();
      await holder;
      expect(await pending).toBe(201);
    });

    it('spreads simultaneous "any doctor" requests over free doctors without double booking', async () => {
      const results = await Promise.all(
        Array.from({ length: 12 }, () =>
          book({ doctorId: undefined }).then((r) => r.status),
        ),
      );

      expect(results.filter((s) => s === 201)).toHaveLength(2);
      expect(results.filter((s) => s === 409)).toHaveLength(10);
      const rows = await prisma.appointment.findMany();
      expect(rows.map((r) => r.doctorId).sort()).toEqual(
        [doctorA, doctorB].sort(),
      );
    });

    it('accepts only real free slots', async () => {
      // Не на сітці, поза робочим часом, у минулому, задалеко наперед.
      await book({ startsAt: at(10, 10) }).expect(409);
      await book({ startsAt: at(18) }).expect(409);
      await book({
        startsAt: new Date(Date.now() - HOUR_MS).toISOString(),
      }).expect(409);
      await book({
        startsAt: kyivToUtc(addDays(DAY, 400), 600).toISOString(),
      }).expect(409);
      expect(await prisma.appointment.count()).toBe(0);
    });

    it('validates input and ignores attempts to set internal fields', async () => {
      await book({ status: 'CONFIRMED' }).expect(400);
      await book({ consent: false }).expect(400);
      await book({ phone: '12345' }).expect(400);
      await book({ firstName: '   ' }).expect(400);
      await book({ startsAt: '2026-12-01T10:00:00' }).expect(400);
      await book({ contactChannel: 'EMAIL' }).expect(400);
      await book({ contactChannel: 'PIGEON' }).expect(400);
      await book({ serviceId: 'not-a-uuid' }).expect(400);
      await book({
        serviceId: '00000000-0000-7000-8000-000000000000',
      }).expect(404);
      expect(await prisma.appointment.count()).toBe(0);
    });

    it('stores the phone in E.164 and limits pending requests per phone', async () => {
      const phone = '050 765 43 21';
      await book({ phone, startsAt: at(9) }).expect(201);
      await book({ phone, startsAt: at(11) }).expect(201);
      await book({ phone, startsAt: at(13) }).expect(201);
      await book({ phone, startsAt: at(15) }).expect(429);

      const rows = await prisma.appointment.findMany();
      expect(rows).toHaveLength(3);
      expect(new Set(rows.map((r) => r.phone))).toEqual(
        new Set(['+380507654321']),
      );
    });

    it('does not offer inactive doctors or services', async () => {
      await prisma.doctor.update({
        where: { id: doctorA },
        data: { isActive: false },
      });
      await book().expect(404);
      expect(await slotStarts()).toContain(at(10));

      await prisma.service.update({
        where: { id: serviceId },
        data: { isActive: false },
      });
      await book({ doctorId: doctorB }).expect(404);
    });
  });

  describe('expiry', () => {
    const expire = (id: string) =>
      prisma.appointment.update({
        where: { id },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });

    it('frees the slot of an overdue request even before the background sweep', async () => {
      const first = await book().expect(201);
      const id = (first.body as { id: string }).id;
      await expire(id);

      // Статус у БД ще PENDING, але слот уже вільний.
      expect(await slotStarts(doctorA)).toContain(at(10));
      await book().expect(201);

      const old = await prisma.appointment.findUniqueOrThrow({ where: { id } });
      expect(old.status).toBe('EXPIRED');
    });

    it('expires overdue requests in the background sweep and refuses to confirm them', async () => {
      const res = await book().expect(201);
      const id = (res.body as { id: string }).id;
      await expire(id);

      await app.get(AppointmentExpiryTask).sweep();

      const row = await prisma.appointment.findUniqueOrThrow({ where: { id } });
      expect(row.status).toBe('EXPIRED');
      expect(row.decidedAt).not.toBeNull();
      await admin(http().post(`/admin/appointments/${id}/confirm`)).expect(409);
    });

    it('never keeps a request pending past the start of the visit', async () => {
      // Найближчий слот на завтра: до нього менше 72 годин.
      const tomorrow = addDays(kyivDateOf(new Date()), 1);
      const startsAt = kyivToUtc(tomorrow, 10 * 60).toISOString();
      const res = await book({ startsAt }).expect(201);
      expect(res.body.expiresAt).toBe(startsAt);
    });
  });

  describe('admin', () => {
    it('requires the admin key', async () => {
      await http().get('/admin/appointments').expect(401);
      await http()
        .get('/admin/appointments')
        .set('Authorization', 'Bearer wrong-key')
        .expect(401);
      await http()
        .post('/admin/services')
        .send({ name: 'X', durationMinutes: 30 })
        .expect(401);
      await admin(http().get('/admin/appointments')).expect(200);
    });

    it('confirms a request once and keeps the slot taken', async () => {
      const id = ((await book().expect(201)).body as { id: string }).id;

      const res = await admin(
        http().post(`/admin/appointments/${id}/confirm`),
      ).expect(200);
      expect(res.body).toMatchObject({
        status: 'CONFIRMED',
        expiresAt: null,
        phone: expect.stringMatching(/^\+380/) as string,
      });

      await admin(http().post(`/admin/appointments/${id}/confirm`)).expect(409);
      await admin(http().post(`/admin/appointments/${id}/reject`)).expect(409);
      await book().expect(409);
    });

    it('frees the slot when a request is rejected or a visit is cancelled', async () => {
      const first = ((await book().expect(201)).body as { id: string }).id;
      const rejected = await admin(
        http().post(`/admin/appointments/${first}/reject`),
      )
        .send({ reason: 'Лікар у відпустці' })
        .expect(200);
      expect(rejected.body).toMatchObject({
        status: 'REJECTED',
        statusReason: 'Лікар у відпустці',
      });

      const second = ((await book().expect(201)).body as { id: string }).id;
      await admin(http().post(`/admin/appointments/${second}/cancel`)).expect(
        409,
      );
      await admin(http().post(`/admin/appointments/${second}/confirm`)).expect(
        200,
      );
      await admin(http().post(`/admin/appointments/${second}/cancel`)).expect(
        200,
      );

      await book().expect(201);
    });

    it('applies only one of two simultaneous decisions', async () => {
      const id = ((await book().expect(201)).body as { id: string }).id;

      const statuses = await Promise.all([
        admin(http().post(`/admin/appointments/${id}/confirm`)).then(
          (r) => r.status,
        ),
        admin(http().post(`/admin/appointments/${id}/reject`)).then(
          (r) => r.status,
        ),
      ]);

      expect(statuses.sort((a, b) => a - b)).toEqual([200, 409]);
    });

    it('creates staff appointments as CONFIRMED and blocks overlaps', async () => {
      const { consent: _consent, ...staffBooking } = booking({
        startsAt: at(10, 10),
      });
      const res = await admin(http().post('/admin/appointments'))
        .send(staffBooking)
        .expect(201);
      expect(res.body).toMatchObject({ status: 'CONFIRMED', source: 'STAFF' });

      await admin(http().post('/admin/appointments'))
        .send({ ...staffBooking, startsAt: at(11) })
        .expect(409);
      await book({ startsAt: at(10) }).expect(409);
      await book({ startsAt: at(11, 30) }).expect(201);
    });

    it('lists appointments with filters', async () => {
      const id = ((await book().expect(201)).body as { id: string }).id;
      await book({ doctorId: doctorB }).expect(201);
      await admin(http().post(`/admin/appointments/${id}/confirm`)).expect(200);

      const all = await admin(http().get('/admin/appointments')).expect(200);
      expect(all.body.total).toBe(2);

      const pending = await admin(
        http().get('/admin/appointments').query({ status: 'PENDING' }),
      ).expect(200);
      expect(pending.body.items).toHaveLength(1);
      expect(pending.body.items[0].doctor.id).toBe(doctorB);

      await admin(
        http().get('/admin/appointments').query({ limit: 1000 }),
      ).expect(400);
    });

    it('manages services, doctors, working hours and schedule exceptions', async () => {
      const service = await admin(http().post('/admin/services'))
        .send({ name: 'Чистка', durationMinutes: 30 })
        .expect(201);
      const doctor = await admin(http().post('/admin/doctors'))
        .send({ firstName: 'Ірина', lastName: 'Мельник' })
        .expect(201);
      const doctorId = (doctor.body as { id: string }).id;
      const newServiceId = (service.body as { id: string }).id;

      await admin(http().put(`/admin/doctors/${doctorId}/services`))
        .send({ serviceIds: [newServiceId] })
        .expect(200);
      await admin(http().put(`/admin/doctors/${doctorId}/services`))
        .send({ serviceIds: ['00000000-0000-7000-8000-000000000000'] })
        .expect(400);

      const weekday = (d: string) =>
        new Date(`${d}T00:00:00Z`).getUTCDay() || 7;
      await admin(http().put(`/admin/doctors/${doctorId}/working-hours`))
        .send({
          items: [
            { weekday: weekday(DAY), startTime: '09:00', endTime: '13:00' },
            { weekday: weekday(DAY), startTime: '12:00', endTime: '15:00' },
          ],
        })
        .expect(400);
      await admin(http().put(`/admin/doctors/${doctorId}/working-hours`))
        .send({
          items: [
            { weekday: weekday(DAY), startTime: '09:00', endTime: '10:00' },
          ],
        })
        .expect(200);

      const slots = async () =>
        (
          (
            await http()
              .get('/availability')
              .query({ serviceId: newServiceId, from: DAY, to: DAY })
              .expect(200)
          ).body as { slots: { startsAt: string }[] }
        ).slots.map((s) => s.startsAt);
      expect(await slots()).toEqual([at(9), at(9, 30)]);

      // Вихідний заміняє розклад дня.
      const dayOff = await admin(
        http().post(`/admin/doctors/${doctorId}/schedule-exceptions`),
      )
        .send({ date: DAY, note: 'Відпустка' })
        .expect(201);
      expect(await slots()).toEqual([]);

      await admin(
        http().delete(
          `/admin/doctors/${doctorId}/schedule-exceptions/${(dayOff.body as { id: string }).id}`,
        ),
      ).expect(204);

      // Інші години саме цього дня.
      await admin(http().post(`/admin/doctors/${doctorId}/schedule-exceptions`))
        .send({ date: DAY, startTime: '15:00', endTime: '16:00' })
        .expect(201);
      expect(await slots()).toEqual([at(15), at(15, 30)]);

      await admin(http().post(`/admin/doctors/${doctorId}/schedule-exceptions`))
        .send({ date: DAY, startTime: '15:00' })
        .expect(400);
      await admin(http().post(`/admin/doctors/${doctorId}/schedule-exceptions`))
        .send({ date: DAY, type: 'WORKING_HOURS' })
        .expect(400);
      expect(dayOff.body).toMatchObject({ type: 'CLOSED', startTime: null });
    });

    describe('schedule closures', () => {
      const exceptionsUrl = () =>
        `/admin/doctors/${doctorA}/schedule-exceptions`;
      const close = (patch: Record<string, unknown> = {}) =>
        admin(http().post(exceptionsUrl())).send({
          date: DAY,
          type: 'CLOSED',
          ...patch,
        });

      it('hides closed slots and brings them back after removal', async () => {
        const closed = await close({
          startTime: '12:00',
          endTime: '14:00',
          note: 'Нарада',
        }).expect(201);
        expect(closed.body).toMatchObject({
          type: 'CLOSED',
          startTime: '12:00',
          endTime: '14:00',
          note: 'Нарада',
        });

        const slots = await slotStarts(doctorA);
        // Прийом триває годину: 11:30 зачіпає 12:00, 14:00 уже ні.
        expect(slots).toContain(at(11));
        expect(slots).not.toContain(at(11, 30));
        expect(slots).not.toContain(at(12));
        expect(slots).not.toContain(at(13, 30));
        expect(slots).toContain(at(14));
        await book({ startsAt: at(12) }).expect(409);

        await admin(
          http().delete(
            `${exceptionsUrl()}/${(closed.body as { id: string }).id}`,
          ),
        ).expect(204);
        expect(await slotStarts(doctorA)).toContain(at(12));
        await book({ startsAt: at(12) }).expect(201);
      });

      it('refuses a closure over a confirmed visit or an active request and keeps them', async () => {
        const { consent: _consent, ...staff } = booking({ startsAt: at(10) });
        await admin(http().post('/admin/appointments'))
          .send(staff)
          .expect(201);
        await book({ startsAt: at(15) }).expect(201);

        const dayRes = await close().expect(409);
        const body = dayRes.body as {
          message: string;
          conflicts: { status: string; startsAt: string; serviceName: string }[];
        };
        expect(body.message).toBe('Closure overlaps existing appointments');
        expect(body.conflicts.map((c) => [c.status, c.startsAt])).toEqual([
          ['CONFIRMED', at(10)],
          ['PENDING', at(15)],
        ]);
        expect(body.conflicts[0].serviceName).toBe('Консультація');

        await close({ startTime: '10:30', endTime: '11:00' }).expect(409);
        await close({ startTime: '14:30', endTime: '15:30' }).expect(409);
        // Впритул до прийому закривати можна.
        await close({ startTime: '11:00', endTime: '12:00' }).expect(201);

        expect(
          await prisma.scheduleException.count({ where: { doctorId: doctorA } }),
        ).toBe(1);
        const kept = await prisma.appointment.findMany({
          where: { doctorId: doctorA },
          orderBy: { startsAt: 'asc' },
          select: { status: true, startsAt: true },
        });
        expect(kept.map((a) => [a.status, a.startsAt.toISOString()])).toEqual([
          ['CONFIRMED', at(10)],
          ['PENDING', at(15)],
        ]);
      });

      it('ignores rejected and overdue requests when closing', async () => {
        const rejected = (
          (await book({ startsAt: at(10) }).expect(201)).body as { id: string }
        ).id;
        await admin(
          http().post(`/admin/appointments/${rejected}/reject`),
        ).expect(200);
        await book({ startsAt: at(16) }).expect(201);
        await prisma.appointment.updateMany({
          where: { doctorId: doctorA, startsAt: new Date(at(16)) },
          data: { expiresAt: new Date(Date.now() - 1000) },
        });

        await close().expect(201);
        expect(await slotStarts(doctorA)).toEqual([]);
      });
    });

    describe('schedule guard', () => {
      const { consent: _consent, ...staffBase } = booking();
      const staff = (startsAt: string, doctorId = doctorA) =>
        admin(http().post('/admin/appointments')).send({
          ...staffBase,
          doctorId,
          serviceId,
          startsAt,
          phone: `+38067${String(++phoneCounter).padStart(7, '0')}`,
        });
      const exceptionsUrl = (doctorId = doctorA) =>
        `/admin/doctors/${doctorId}/schedule-exceptions`;
      const weekly = (start: string, end: string) => ({
        items: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
          weekday,
          startTime: start,
          endTime: end,
        })),
      });
      type Conflicts = { conflicts: { startsAt: string; status: string }[] };

      it('accepts a staff visit only inside current working hours', async () => {
        // Лікар працює 09:00-18:00, прийом триває годину.
        await staff(at(8, 30)).expect(409);
        await staff(at(17, 30)).expect(409);
        await staff(at(19)).expect(409);
        await staff(at(17)).expect(201);
        // Не на сітці слотів, але в робочих годинах.
        await staff(at(10, 10)).expect(201);
        await staff(at(10, 40)).expect(409);
      });

      it('refuses a staff visit in a closed slot and keeps nothing', async () => {
        await admin(http().post(exceptionsUrl()))
          .send({ date: DAY, type: 'CLOSED', startTime: '12:00', endTime: '13:00' })
          .expect(201);
        const res = await staff(at(11, 30)).expect(409);
        expect((res.body as { message: string }).message).toMatch(
          /closed in the schedule/,
        );
        await staff(at(12)).expect(409);
        await staff(at(13)).expect(201);
        await staff(at(11)).expect(201);

        await admin(http().post(exceptionsUrl()))
          .send({ date: addDays(DAY, 1), type: 'CLOSED' })
          .expect(201);
        await staff(kyivToUtc(addDays(DAY, 1), 10 * 60).toISOString()).expect(
          409,
        );
        expect(
          await prisma.appointment.count({ where: { doctorId: doctorA } }),
        ).toBe(2);
      });

      it('refuses weekly hours that would leave visits outside working time', async () => {
        await staff(at(15)).expect(201);
        await book({ startsAt: at(10) }).expect(201);

        const res = await admin(
          http().put(`/admin/doctors/${doctorA}/working-hours`),
        )
          .send(weekly('09:00', '12:00'))
          .expect(409);
        expect(
          (res.body as Conflicts).conflicts.map((c) => [c.status, c.startsAt]),
        ).toEqual([['CONFIRMED', at(15)]]);
        // Розклад і записи без змін.
        expect(
          await prisma.workingHours.count({
            where: { doctorId: doctorA, endMinute: 18 * 60 },
          }),
        ).toBe(7);
        expect(
          await prisma.appointment.count({ where: { doctorId: doctorA } }),
        ).toBe(2);

        // Години, у які записи вміщаються, зберігаються.
        await admin(http().put(`/admin/doctors/${doctorA}/working-hours`))
          .send(weekly('10:00', '16:00'))
          .expect(200);
        // Видалення всіх годин теж зміна.
        await admin(http().put(`/admin/doctors/${doctorA}/working-hours`))
          .send({ items: [] })
          .expect(409);
      });

      it('refuses other working hours that leave a visit outside, and their removal', async () => {
        await staff(at(10)).expect(201);

        const narrow = await admin(http().post(exceptionsUrl()))
          .send({ date: DAY, type: 'WORKING_HOURS', startTime: '14:00', endTime: '16:00' })
          .expect(409);
        expect(
          (narrow.body as Conflicts).conflicts.map((c) => c.startsAt),
        ).toEqual([at(10)]);
        expect(
          await prisma.scheduleException.count({ where: { doctorId: doctorA } }),
        ).toBe(0);

        // Довший день: вечірній запис можливий лише завдяки винятку.
        const longDay = await admin(http().post(exceptionsUrl()))
          .send({ date: DAY, type: 'WORKING_HOURS', startTime: '09:00', endTime: '21:00' })
          .expect(201);
        await staff(at(19)).expect(201);
        const longDayId = (longDay.body as { id: string }).id;

        const removal = await admin(
          http().delete(`${exceptionsUrl()}/${longDayId}`),
        ).expect(409);
        expect(
          (removal.body as Conflicts).conflicts.map((c) => c.startsAt),
        ).toEqual([at(19)]);
        expect(
          await prisma.scheduleException.count({ where: { id: longDayId } }),
        ).toBe(1);

        // Коли вечірній запис скасовано, виняток можна прибрати.
        const evening = await prisma.appointment.findFirstOrThrow({
          where: { doctorId: doctorA, startsAt: new Date(at(19)) },
        });
        await admin(
          http().post(`/admin/appointments/${evening.id}/cancel`),
        ).expect(200);
        await admin(
          http().delete(`${exceptionsUrl()}/${longDayId}`),
        ).expect(204);
      });

      it('does not let visits that were already outside working hours block changes', async () => {
        // Давній запис о 20:00, зроблений до появи перевірки годин.
        await prisma.appointment.create({
          data: {
            doctorId: doctorA,
            serviceId,
            startsAt: new Date(at(20)),
            endsAt: new Date(at(21)),
            status: 'CONFIRMED',
            source: 'STAFF',
            patientFirstName: 'Давній',
            patientLastName: 'Запис',
            phone: '+380501112233',
            contactChannel: 'PHONE_CALL',
          },
        });
        await admin(http().put(`/admin/doctors/${doctorA}/working-hours`))
          .send(weekly('09:00', '17:00'))
          .expect(200);
        // Минулі прийоми теж не заважають.
        await prisma.appointment.create({
          data: {
            doctorId: doctorA,
            serviceId,
            startsAt: new Date(Date.now() - 3 * HOUR_MS),
            endsAt: new Date(Date.now() - 2 * HOUR_MS),
            status: 'CONFIRMED',
            source: 'STAFF',
            patientFirstName: 'Минулий',
            patientLastName: 'Запис',
            phone: '+380501112244',
            contactChannel: 'PHONE_CALL',
          },
        });
        await admin(http().put(`/admin/doctors/${doctorA}/working-hours`))
          .send({ items: [] })
          .expect(200);
      });

      /** Тримає блокування лікаря, поки не викличуть release. */
      async function holdDoctorLock(doctorId: string) {
        let release = (): void => {};
        const gate = new Promise<void>((resolve) => (release = resolve));
        let locked = (): void => {};
        const taken = new Promise<void>((resolve) => (locked = resolve));
        const holder = prisma.$transaction(
          async (tx) => {
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${doctorId}, 0))`;
            locked();
            await gate;
          },
          { timeout: 15_000 },
        );
        await taken;
        return async () => {
          release();
          await holder;
        };
      }
      const pause = (ms: number) =>
        new Promise((resolve) => setTimeout(resolve, ms));
      const closure = (from: string, to: string) =>
        admin(http().post(exceptionsUrl())).send({
          date: DAY,
          type: 'CLOSED',
          startTime: from,
          endTime: to,
        });

      it('serialises a staff visit and a closure of the same time: closure first', async () => {
        const release = await holdDoctorLock(doctorA);
        const closing = closure('12:00', '13:00').then((r) => r.status);
        await pause(200);
        const visit = staff(at(12)).then((r) => r.status);
        await pause(200);
        await release();
        expect([await closing, await visit]).toEqual([201, 409]);
        expect(
          await prisma.appointment.count({ where: { doctorId: doctorA } }),
        ).toBe(0);
      });

      it('serialises a staff visit and a closure of the same time: visit first', async () => {
        const release = await holdDoctorLock(doctorA);
        const visit = staff(at(12)).then((r) => r.status);
        await pause(200);
        const closing = closure('12:00', '13:00').then((r) => r.status);
        await pause(200);
        await release();
        expect([await visit, await closing]).toEqual([201, 409]);
        expect(
          await prisma.scheduleException.count({ where: { doctorId: doctorA } }),
        ).toBe(0);
      });

      it('never keeps both a visit and a closure when they really race', async () => {
        for (let hour = 9; hour < 17; hour++) {
          const time = `${String(hour).padStart(2, '0')}:00`;
          const end = `${String(hour + 1).padStart(2, '0')}:00`;
          const statuses = await Promise.all([
            staff(at(hour)).then((r) => r.status),
            closure(time, end).then((r) => r.status),
          ]);
          expect(statuses.sort((a, b) => a - b)).toEqual([201, 409]);
        }
        // Жоден запис не лежить у закритому часі.
        const closures = await prisma.scheduleException.findMany({
          where: { doctorId: doctorA },
        });
        const visits = await prisma.appointment.findMany({
          where: { doctorId: doctorA },
        });
        expect(closures.length + visits.length).toBe(8);
        for (const visit of visits) {
          for (const c of closures) {
            const from = kyivToUtc(DAY, c.startMinute ?? 0).getTime();
            const to = kyivToUtc(DAY, c.endMinute ?? 24 * 60).getTime();
            expect(
              visit.startsAt.getTime() < to && from < visit.endsAt.getTime(),
            ).toBe(false);
          }
        }
      });
    });
  });

  describe('database guarantees', () => {
    const row = (status: 'PENDING' | 'CONFIRMED' | 'REJECTED') => ({
      doctorId: doctorA,
      serviceId,
      startsAt: new Date(at(10)),
      endsAt: new Date(at(11)),
      status,
      source: 'STAFF' as const,
      expiresAt: status === 'PENDING' ? new Date(at(9)) : null,
      patientFirstName: 'A',
      patientLastName: 'B',
      phone: '+380500000000',
      contactChannel: 'SMS' as const,
    });

    it('rejects overlapping active rows written directly, bypassing the service', async () => {
      await prisma.appointment.create({ data: row('PENDING') });

      const error: unknown = await prisma.appointment
        .create({ data: row('CONFIRMED') })
        .catch((e: unknown) => e);
      expect(isOverlapViolation(error)).toBe(true);

      // Неактивні статуси слот не займають.
      await prisma.appointment.create({ data: row('REJECTED') });
      // Інший лікар у той самий час дозволений.
      await prisma.appointment.create({
        data: { ...row('CONFIRMED'), doctorId: doctorB },
      });
    });

    it('survives a true race: 30 simultaneous inserts of the same slot', async () => {
      // HTTP-тест вище частково відсіює запити перевіркою доступності. Тут
      // усі вставки справді стартують разом і впираються лише в обмеження БД.
      const outcomes = await Promise.all(
        Array.from({ length: 30 }, () =>
          prisma.appointment.create({ data: row('CONFIRMED') }).then(
            () => 'created',
            (e: unknown) => (isOverlapViolation(e) ? 'overlap' : 'other'),
          ),
        ),
      );
      expect(outcomes.filter((o) => o === 'created')).toHaveLength(1);
      expect(await prisma.appointment.count()).toBe(1);
    });

    it('rejects a PENDING row without expiry and an inverted time range', async () => {
      await expect(
        prisma.appointment.create({
          data: { ...row('PENDING'), expiresAt: null },
        }),
      ).rejects.toThrow();
      await expect(
        prisma.appointment.create({
          data: { ...row('CONFIRMED'), endsAt: new Date(at(9)) },
        }),
      ).rejects.toThrow();
    });
  });
});

describe('rate limiting and configuration', () => {
  it('throttles the public booking endpoint per client', async () => {
    const app = await createApp(true);
    try {
      const statuses: number[] = [];
      for (let i = 0; i < 6; i++) {
        const res = await request(app.getHttpServer())
          .post('/appointments')
          .send({});
        statuses.push(res.status);
      }
      expect(statuses).toEqual([400, 400, 400, 400, 400, 429]);
    } finally {
      await app.close();
    }
  });

  it('reads the PENDING lifetime from BOOKING_PENDING_TTL_HOURS', async () => {
    process.env.BOOKING_PENDING_TTL_HOURS = '2';
    const app = await createApp();
    try {
      const prisma = app.get(PrismaService);
      await prisma.$executeRaw`TRUNCATE appointments, schedule_exceptions, working_hours, doctor_services, doctors, services`;
      const service = await prisma.service.create({
        data: { name: 'Огляд', durationMinutes: 30 },
      });
      const doctor = await prisma.doctor.create({
        data: {
          firstName: 'Тест',
          lastName: 'Лікар',
          services: { create: { serviceId: service.id } },
          workingHours: {
            create: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
              weekday,
              startMinute: 0,
              endMinute: 1440,
            })),
          },
        },
      });

      const res = await request(app.getHttpServer())
        .post('/appointments')
        .send({
          serviceId: service.id,
          doctorId: doctor.id,
          startsAt: at(10),
          firstName: 'Олена',
          lastName: 'Коваль',
          phone: '+380501112233',
          contactChannel: 'SMS',
          consent: true,
        })
        .expect(201);

      const ttl = Date.parse(res.body.expiresAt as string) - Date.now();
      expect(ttl).toBeGreaterThan(1.9 * HOUR_MS);
      expect(ttl).toBeLessThanOrEqual(2 * HOUR_MS);
    } finally {
      delete process.env.BOOKING_PENDING_TTL_HOURS;
      await app.close();
    }
  });
});
