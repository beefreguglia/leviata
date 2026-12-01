import { HeaderSkeleton, ListSkeleton, LoadingRegion } from "@/components/layout/skeletons";

export default function Loading() {
  return (
    <LoadingRegion label="Carregando os pilotos">
      <HeaderSkeleton />
      <ListSkeleton />
    </LoadingRegion>
  );
}
