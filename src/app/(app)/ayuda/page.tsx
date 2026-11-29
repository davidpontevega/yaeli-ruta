import { requireUser } from "@/server/auth";
import { GUIDES, HelpPage, visibleGuides } from "@/modules/help";

export default async function HelpRoute() {
  const user = await requireUser();
  return <HelpPage guides={visibleGuides(GUIDES, user.role, user.hiddenMenus)} />;
}
