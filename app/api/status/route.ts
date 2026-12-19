import { getAppConfig } from "@/lib/admin-config";

export async function GET() {
  const config = await getAppConfig();
  return Response.json(
    {
      signupsEnabled: config.signupsEnabled,
      imagesEnabled: config.imagesEnabled,
      abliteratedEnabled: config.abliteratedEnabled,
      maintenanceBanner: config.maintenanceBanner,
    },
    { headers: { "Cache-Control": "public, max-age=10" } }
  );
}
