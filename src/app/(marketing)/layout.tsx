import { CartProvider } from "@/components/cart-provider";
import { Footer } from "@/components/footer";
import { Header } from "@/components/header";
import { getSaleBanner } from "@/lib/sale";

export default async function MarketingLayout({ children }: { children: React.ReactNode }) {
  const saleBanner = await getSaleBanner();
  return (
    <CartProvider>
      <Header saleEnabled={saleBanner.enabled} />
      <main className="container-shell py-8 md:py-12">{children}</main>
      <Footer saleEnabled={saleBanner.enabled} />
    </CartProvider>
  );
}
