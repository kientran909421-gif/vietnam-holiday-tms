import * as React from "react";
import { QuotationsWorkspace } from "@/components/quotations/quotations-workspace";

export default function QuotationsPage() {
  return (
    <React.Suspense fallback={null}>
      <QuotationsWorkspace />
    </React.Suspense>
  );
}
