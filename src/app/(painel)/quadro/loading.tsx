import { BlockSkeleton, HeaderSkeleton, LoadingRegion } from "@/components/layout/skeletons";

export default function Loading() {
  return (
    <LoadingRegion label="Carregando o quadro">
      <HeaderSkeleton />
      <BlockSkeleton className="h-[calc(100svh-23rem)] min-h-[26rem]" />
    </LoadingRegion>
  );
}
