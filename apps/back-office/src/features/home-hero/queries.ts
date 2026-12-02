import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query"

import type { HomeHeroSlideInput } from "@effy/shared-types"

import * as repo from "./repo"

/** Every Home hero read sits under this key; the live kind `promotions` invalidates it (071). */
export const HOME_HERO_ROOT = ["back-office", "home-hero"] as const

export const homeHeroSlidesQuery = () => queryOptions({ queryKey: [...HOME_HERO_ROOT, "list"] as const, queryFn: repo.listSlides })
export const homeHeroSlideQuery = (id: string) =>
  queryOptions({ queryKey: [...HOME_HERO_ROOT, "detail", id] as const, queryFn: () => repo.getSlide(id) })

function useInvalidating<A, R>(fn: (a: A) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: fn,
    // Settled, not success: a refusal (slide_changed, order_changed) re-reads what is stored now.
    onSettled: () => void qc.invalidateQueries({ queryKey: HOME_HERO_ROOT }),
  })
}

export const useCreateSlide = () => useInvalidating((b: HomeHeroSlideInput) => repo.createSlide(b))
export const useUpdateSlide = (id: string) =>
  useInvalidating((b: HomeHeroSlideInput & { version: number }) => repo.updateSlide(id, b))
export const useDeleteSlide = () => useInvalidating((a: { id: string; version: number }) => repo.deleteSlide(a.id, a.version))
export const useSlideAction = () =>
  useInvalidating((a: { id: string; action: "hide" | "show"; version: number }) => repo.slideAction(a.id, a.action, a.version))
export const useReorderSlides = () => useInvalidating((ids: string[]) => repo.reorderSlides(ids))
export const useUploadPicture = (id: string) =>
  useInvalidating((a: { file: File; version: number }) => repo.uploadPicture(id, a.file, a.version))
export const useRemovePicture = (id: string) => useInvalidating((version: number) => repo.removePicture(id, version))
