import { SignupWizard } from "@/components/signup-wizard";
import { smsSignInAvailable } from "@/lib/sms-code-sender";

// Whether texted codes work is a server setting (SEMAPHORE_API_KEY), so read it per request.
export const dynamic = "force-dynamic";

export default function SignupPage() {
  return <SignupWizard smsEnabled={smsSignInAvailable()} />;
}
