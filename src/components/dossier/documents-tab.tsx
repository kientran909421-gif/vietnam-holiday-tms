"use client";

import * as React from "react";
import { FileText, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { DOCUMENTS } from "./documents";
import type { TabProps } from "./types";

export function DocumentsTab({ data }: TabProps) {
  const [openKey, setOpenKey] = React.useState<string | null>(null);
  const [guideIndex, setGuideIndex] = React.useState(0);
  const documents = DOCUMENTS.filter((x) => !x.show || x.show(data));
  const doc = documents.find((x) => x.key === openKey);
  const guides = data.departure.guideAssignments;

  return (
    <div className="space-y-4">
      {!data.company.legalName && (
        <p className="rounded-md border border-warning/40 bg-warning/10 p-3 text-xs">
          Chưa có thông tin công ty (tên, địa chỉ, giấy phép). Nhập ở trang Cài đặt để in ra đầy đủ.
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {documents.map((x) => (
          <button
            key={x.key}
            type="button"
            onClick={() => setOpenKey(x.key)}
            className="flex items-start gap-3 rounded-lg border bg-card p-4 text-left hover:border-accent"
          >
            <FileText className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
            <span>
              <span className="block text-sm font-medium">{x.label}</span>
              <span className="text-xs text-muted-foreground">{x.note}</span>
            </span>
          </button>
        ))}
      </div>

      {doc && (
        <Modal open onClose={() => setOpenKey(null)} title={doc.label} size="xl">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 print:hidden">
            <p className="text-xs text-muted-foreground">
              Bấm vào chữ để sửa trước khi in. Phần sửa ở đây chỉ có trên bản in, không lưu vào hồ sơ.
              {doc.warning && <span className="block text-warning">{doc.warning}</span>}
            </p>
            <div className="flex items-center gap-2">
              {guides.length > 1 && (
                <Select
                  aria-label="Hướng dẫn viên"
                  className="h-8 w-48 text-xs"
                  value={guideIndex}
                  onChange={(e) => setGuideIndex(Number(e.target.value))}
                >
                  {guides.map((a, i) => (
                    <option key={a.id} value={i}>
                      {a.guide.fullName}
                    </option>
                  ))}
                </Select>
              )}
              <Button size="sm" onClick={() => window.print()}>
                <Printer className="h-3.5 w-3.5" />
                In / Lưu PDF
              </Button>
            </div>
          </div>
          <div
            key={`${doc.key}-${guideIndex}`}
            contentEditable
            suppressContentEditableWarning
            spellCheck={false}
            className={`document outline-none ${doc.landscape ? "print-landscape" : ""}`}
          >
            <doc.Body data={data} guide={guides[guideIndex]?.guide} />
          </div>
        </Modal>
      )}
    </div>
  );
}
