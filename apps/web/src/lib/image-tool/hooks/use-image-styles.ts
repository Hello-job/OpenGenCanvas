import { useQuery } from '@tanstack/react-query'
import { getImageStyles } from '../services/image-tool'

export function useImageStyles() {
  return useQuery({
    queryKey: ['image-tool-styles'],
    queryFn: ({ signal }) => getImageStyles(signal),
    staleTime: 30000,
    retry: false,
  })
}
