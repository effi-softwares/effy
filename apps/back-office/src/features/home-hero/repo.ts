import type { AdminHomeHeroListDTO, AdminHomeHeroSlideDTO, HomeHeroSlideInput } from "@effy/shared-types"

import { api } from "@/lib/api"

const BASE = "/admin/v1/home-hero"

export const listSlides = () => api.get<AdminHomeHeroListDTO>(`${BASE}/slides`)
export const getSlide = (id: string) => api.get<AdminHomeHeroSlideDTO>(`${BASE}/slides/${id}`)
export const createSlide = (body: HomeHeroSlideInput) => api.post<AdminHomeHeroSlideDTO>(`${BASE}/slides`, body)
export const updateSlide = (id: string, body: HomeHeroSlideInput & { version: number }) =>
  api.put<AdminHomeHeroSlideDTO>(`${BASE}/slides/${id}`, body)
export const deleteSlide = (id: string, version: number) => api.delete<void>(`${BASE}/slides/${id}?version=${version}`)
export const slideAction = (id: string, action: "hide" | "show", version: number) =>
  api.post<AdminHomeHeroSlideDTO>(`${BASE}/slides/${id}/actions`, { action, version })
export const reorderSlides = (ids: string[]) => api.put<{ slides: AdminHomeHeroSlideDTO[] }>(`${BASE}/order`, { ids })

/** Presign, PUT straight to the bucket, then confirm - the service reads the file and keeps it only if it may be used. */
export async function uploadPicture(id: string, file: File, version: number): Promise<AdminHomeHeroSlideDTO> {
  const target = await api.post<{ uploadUrl: string; storageKey: string }>(`${BASE}/slides/${id}/picture`, {
    step: "upload",
    contentType: file.type,
    fileSize: file.size,
  })
  const res = await fetch(target.uploadUrl, { method: "PUT", body: file, headers: { "content-type": file.type } })
  if (!res.ok) throw new Error("the picture could not be uploaded")
  return api.post<AdminHomeHeroSlideDTO>(`${BASE}/slides/${id}/picture`, { step: "confirm", storageKey: target.storageKey, version })
}

export const removePicture = (id: string, version: number) =>
  api.post<AdminHomeHeroSlideDTO>(`${BASE}/slides/${id}/picture`, { step: "remove", version })

