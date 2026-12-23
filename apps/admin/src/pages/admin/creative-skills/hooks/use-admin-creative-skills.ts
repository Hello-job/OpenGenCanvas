import { useQuery } from '@tanstack/react-query'
import { getAdminCreativeSkills } from '../services/creative-skills'

export function useAdminCreativeSkills() {
  return useQuery({
    queryKey: ['admin-creative-skills'],
    queryFn: getAdminCreativeSkills,
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: 'always',
  })
}
