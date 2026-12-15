import { Suspense } from "react";
import { PatternAdminShell } from "@/components/pattern-admin-shell";
import { PostsStudio } from "@/components/marketing-studio/posts-studio";

export default function MarketingStudioPostsPage() {
  return (
    <PatternAdminShell title="Marketing Studio">
      <Suspense>
        <PostsStudio />
      </Suspense>
    </PatternAdminShell>
  );
}
