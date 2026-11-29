import { requireUser } from "@/server/auth";
import { MyRoute } from "@/modules/delivery";
import { HelpLink } from "@/modules/help";

export default async function MyRoutePage() {
  const me = await requireUser();
  return (
    <div className="flex flex-col gap-2">
      <div className="flex justify-end">
        <HelpLink id="mi-ruta" />
      </div>
      <MyRoute userId={me.id} role={me.role} />
    </div>
  );
}
