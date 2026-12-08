import { baseUrl } from "@/api/baseUrl";

export function pairingLink(camera: string, code: string) {
  const base = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
  const url = new URL("phone-camera.html", base);
  url.searchParams.set("camera", camera);
  url.searchParams.set("code", code);
  return url.toString();
}

export function errorMessage(error: unknown): string {
  const apiError = error as {
    response?: { data?: { message?: string; detail?: string } };
    message?: string;
  };
  return (
    apiError.response?.data?.message ||
    apiError.response?.data?.detail ||
    apiError.message ||
    ""
  );
}
