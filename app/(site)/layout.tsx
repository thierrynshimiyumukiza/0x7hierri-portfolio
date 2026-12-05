import type { ReactNode } from "react";
import Navbar from "@/components/site/Navbar";
import Footer from "@/components/site/Footer";
import RevealOnScroll from "@/components/site/RevealOnScroll";
import { createClient } from "@/lib/supabase/server";
import type { Tables } from "@/types/database";

export default async function SiteLayout({ children }: { children: ReactNode }) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("navigation")
    .select("label,url,is_external")
    .eq("visible", true)
    .order("display_order", { ascending: true });

  const items =
    (data as Pick<Tables<"navigation">, "label" | "url" | "is_external">[] | null)?.map((item) => ({
      label: item.label,
      url: item.url,
      isExternal: item.is_external,
    })) ?? [];

  const safeItems = error ? [] : items;

  return (
    <div className="site-shell ui-page flex min-h-screen flex-col bg-[--bg-base]">
      <Navbar items={safeItems} />
      <main className="flex-1">{children}</main>
      <Footer />
      <RevealOnScroll />
    </div>
  );
}
