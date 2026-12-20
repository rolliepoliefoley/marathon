import { redirect } from "next/navigation";

export default async function Page({ params }: PageProps<"/p/[key]">) {
  const { key } = await params;
  redirect(`/p/${key}/board`);
}
