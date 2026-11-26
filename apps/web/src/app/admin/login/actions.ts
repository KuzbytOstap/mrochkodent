"use server";

import { redirect } from "next/navigation";
import { ADMIN_PATH, signInAdmin } from "@/lib/admin-session";
import type { LoginState } from "@/lib/admin-types";

/**
 * Вхід персоналу для useActionState. Після успіху веде в адмінку, а відмову
 * повертає значенням, щоб форма показала її поруч із полем.
 */
export async function login(
  _previous: LoginState,
  formData: FormData,
): Promise<LoginState> {
  // Прямий POST може передати що завгодно замість форми: це теж невдала
  // спроба входу, а не помилка сервера.
  const password =
    typeof formData?.get === "function" ? formData.get("password") : null;

  const error = await signInAdmin(typeof password === "string" ? password : "");
  if (error) return { error };
  redirect(ADMIN_PATH);
}
