import { Compass } from "lucide-react";
import { NoticeCard, NoticeLink } from "@/components/ui/NoticeCard";

export default function NotFound() {
  return (
    <NoticeCard
      title="Page Not Found"
      icon={<Compass aria-hidden="true" />}
      testId="page-not-found"
      actions={<NoticeLink href="/">Go to the Start Page</NoticeLink>}
    >
      <p>There is nothing at this address. It may have been moved, or the link may be incomplete.</p>
    </NoticeCard>
  );
}
