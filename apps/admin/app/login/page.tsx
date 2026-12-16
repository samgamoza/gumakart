import { Suspense } from "react";
import { LoginForm } from "@/components/login-form";
import { smsSignInAvailable } from "@/lib/sms-code-sender";

// Whether texted codes work is a server setting (SEMAPHORE_API_KEY), so read it per request.
export const dynamic = "force-dynamic";

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm smsEnabled={smsSignInAvailable()} />
    </Suspense>
  );
}
