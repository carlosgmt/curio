import { redirect } from "next/navigation";

export default function TasteGraphRedirectPage() {
  redirect("/?mode=search");
}
