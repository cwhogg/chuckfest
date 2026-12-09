import { SuppliesPage } from '../supplies-page'

export const metadata = { title: 'Shared gear' }

export default async function GearPage({ searchParams }: PageProps<'/trip/gear'>) {
  return <SuppliesPage kind="gear" forMember={(await searchParams).for} />
}
