import { vnd } from "./types";

export function Total({
  label,
  value,
  strong,
}: {
  label: string;
  value: number | null;
  strong?: boolean;
}) {
  return (
    <p className={`flex justify-between ${strong ? "border-t pt-2 font-semibold" : ""}`}>
      <span>{label}</span>
      <span>{vnd(value)}</span>
    </p>
  );
}
