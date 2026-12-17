import { CustomerProfileView } from "@/components/customers/customer-profile";

export default async function CustomerPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <CustomerProfileView customerId={id} />;
}
