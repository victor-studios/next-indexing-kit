// The child only returns its own param; it is called once per parent param set.
export function generateStaticParams({ params }: { params: { lang?: string } }) {
  return [{ slug: `${params.lang}-first` }, { slug: `${params.lang}-second` }];
}
export default function Page() {
  return null;
}
