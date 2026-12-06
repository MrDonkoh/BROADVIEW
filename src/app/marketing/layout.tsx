import { MarketingHeader, MarketingFooter } from "./_components/MarketingChrome";
import { BackToTop } from "./_components/effects";

export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <MarketingHeader />
      {children}
      <MarketingFooter />
      <BackToTop />
    </>
  );
}
