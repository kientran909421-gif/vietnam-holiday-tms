import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

interface ModuleFoundationProps {
  title: string;
  description: string;
  phase: string;
  plannedCapabilities: string[];
}

export function ModuleFoundation({
  title,
  description,
  phase,
  plannedCapabilities,
}: ModuleFoundationProps) {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">{title}</h1>
          <p className="text-xs text-muted-foreground">{description}</p>
        </div>
        <Badge variant="accent">Lộ trình triển khai: {phase}</Badge>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Phạm vi nghiệp vụ đã thiết kế trong Database & RBAC</CardTitle>
          <CardDescription>
            Schema PostgreSQL và phân quyền backend cho module này đã sẵn sàng. Giao diện thao tác và luồng nghiệp vụ sẽ được hoàn thiện đầy đủ ở {phase}.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="grid gap-2 text-sm text-muted-foreground sm:grid-cols-2">
            {plannedCapabilities.map((cap) => (
              <li key={cap} className="flex items-start gap-2 rounded-md border bg-muted/30 p-3">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
                <span className="text-foreground">{cap}</span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
