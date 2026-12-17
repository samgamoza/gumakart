import { Frontend2Landing } from "@/components/marketing/Frontend2Landing";

// Explicit preview of frontend2 (the older dark GumaKart landing), regardless of the active-landing
// toggle. The address stays /guma-one-ai so existing links keep working.
export const metadata = {
  title: "GumaKart — Philippine Social Commerce",
};

export default function GumaOneAiPage() {
  return <Frontend2Landing />;
}
