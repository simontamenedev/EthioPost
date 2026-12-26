import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "../../../../lib/api/client";

export type BrandingPayload = {
  name?: string;
  welcome_message?: string | null;
  primary_color?: string;
  secondary_color?: string;
  remove_logo?: boolean;
};

export function useUpdateBranding() {
  const queryClient = useQueryClient();
  return useMutation<unknown, ApiError, BrandingPayload>({
    mutationFn: (payload) => api("/tenants/me/branding", { method: "PATCH", json: payload }),
    // refetch everything, so the new name and colors show wherever the organization appears
    onSuccess: () => queryClient.invalidateQueries(),
  });
}

export function useUploadLogo() {
  const queryClient = useQueryClient();
  return useMutation<unknown, ApiError, File>({
    mutationFn: (file) => {
      const form = new FormData();
      form.append("file", file);
      // `formData`: the client leaves Content-Type to the browser
      return api("/tenants/me/logo", { method: "POST", formData: form });
    },
    onSuccess: () => queryClient.invalidateQueries(),
  });
}