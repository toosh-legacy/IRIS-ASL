import type { Metadata } from "next";
import { LoginForm } from "@/components/landing/login-form";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage() {
  return <LoginForm />;
}
