import { DossierView } from "@/components/dossier/dossier-view";

export default async function DossierPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <DossierView departureId={id} />;
}
