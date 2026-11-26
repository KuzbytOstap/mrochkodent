import { Injectable, NotFoundException } from '@nestjs/common';
import { isRecordNotFound } from '../common/prisma-errors.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  CreateServiceDto,
  ServiceDto,
  UpdateServiceDto,
} from './service.dto.js';

const SELECT = {
  id: true,
  name: true,
  description: true,
  durationMinutes: true,
  isActive: true,
} as const;

/** Довідник послуг клініки. */
@Injectable()
export class ServiceCatalogService {
  constructor(private readonly prisma: PrismaService) {}

  list(onlyActive: boolean): Promise<ServiceDto[]> {
    return this.prisma.service.findMany({
      where: onlyActive ? { isActive: true } : undefined,
      orderBy: { name: 'asc' },
      select: SELECT,
    });
  }

  create(dto: CreateServiceDto): Promise<ServiceDto> {
    return this.prisma.service.create({ data: dto, select: SELECT });
  }

  async update(id: string, dto: UpdateServiceDto): Promise<ServiceDto> {
    try {
      return await this.prisma.service.update({
        where: { id },
        data: dto,
        select: SELECT,
      });
    } catch (error) {
      if (isRecordNotFound(error)) {
        throw new NotFoundException('Service not found');
      }
      throw error;
    }
  }
}
