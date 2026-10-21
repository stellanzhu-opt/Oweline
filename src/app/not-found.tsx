import Link from "next/link";
import { ArrowLeft, ArrowRight, FileQuestion } from "lucide-react";
import { SiteNav } from "@/components/site-nav";
import { SiteFooter } from "@/components/site-footer";
import { Button } from "@/components/ui";
import { getLang } from "@/i18n";

export default async function NotFound() {
  const lang = await getLang();
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <SiteNav lang={lang} />
      <main id="main-content" className="flex flex-1 items-center justify-center px-5 py-24 md:px-8">
        <div className="relative mx-auto max-w-xl text-center">
          <p className="text-[7rem] font-black leading-none tracking-[-0.08em] text-primary/15">404</p>
          <div className="-mt-10"><FileQuestion className="mx-auto size-9 text-primary" /></div>
          <h1 className="mt-6 text-3xl font-bold tracking-tight md:text-4xl">{lang === "zh" ? "页面没有找到" : "Page not found"}</h1>
          <p className="mt-3 text-sm leading-6 text-muted-foreground md:text-base">{lang === "zh" ? "链接可能已过期，或页面已经移动。可以先回到首页，或查看产品文档。" : "The link may have expired or the page may have moved. Return home or read the product documentation."}</p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link href="/"><Button variant="heroOutline"><ArrowLeft />{lang === "zh" ? "回首页" : "Back home"}</Button></Link>
            <Link href="/docs"><Button>{lang === "zh" ? "打开文档" : "Open docs"}<ArrowRight /></Button></Link>
          </div>
        </div>
      </main>
      <SiteFooter lang={lang} />
    </div>
  );
}
