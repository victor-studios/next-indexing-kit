export function generateStaticParams({ params }: { params: { lang?: string; cat?: string } }) {
  return [{ id: `${params.cat}-1` }, { id: `${params.cat}-2` }];
}
export default function Page() {
  return null;
}
