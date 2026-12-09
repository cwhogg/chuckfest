import { SuppliesPage } from '../supplies-page'

export const metadata = { title: 'Shared food' }

export default async function FoodPage({ searchParams }: PageProps<'/trip/food'>) {
  return <SuppliesPage kind="food" forMember={(await searchParams).for} />
}
