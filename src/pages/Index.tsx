import { useEffect, useState } from "react";
import Navbar from "@/components/Navbar";
import ArtworkCard from "@/components/ArtworkCard";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Palette, Sparkles, Shield, Banknote } from "lucide-react";
import { Link } from "react-router-dom";

interface Artwork {
  id: string;
  title: string;
  description: string | null;
  price: number;
  image_url: string;
  artist_id: string;
  stock_quantity: number;
  is_available?: boolean;
  created_at?: string;
}

const Index = () => {
  const [artworks, setArtworks] = useState<Artwork[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchArtworks();

    // ✅ Realtime subscription for both artworks and orders
    const channel = supabase
      .channel("realtime-artworks-orders")
      // Listen to changes in artworks table
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "artworks" },
        (payload) => handleArtworkChange(payload)
      )
      // Listen to changes in orders table to detect sales/stock changes
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "orders" },
        async (payload) => {
          console.log("Realtime order event:", payload);
          // When an order is inserted or updated, re-check artworks stock
          await refreshStockState();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  const fetchArtworks = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("artworks")
      .select("*")
      .eq("is_available", true)
      .order("created_at", { ascending: false })
      .limit(12);

    if (error) console.error(error);
    if (data) setArtworks(data.filter((a) => a.stock_quantity > 0));
    setLoading(false);
  };

  // --- Handles realtime changes in artworks table ---
  const handleArtworkChange = (payload: any) => {
    console.log("Realtime artwork event:", payload);

    if (payload.eventType === "DELETE") {
      setArtworks((prev) => prev.filter((a) => a.id !== payload.old.id));
    } else if (payload.eventType === "INSERT") {
      if (payload.new.is_available && payload.new.stock_quantity > 0) {
        setArtworks((prev) => [payload.new, ...prev]);
      }
    } else if (payload.eventType === "UPDATE") {
      // If stock is 0 or marked unavailable → remove
      if (
        payload.new.stock_quantity <= 0 ||
        payload.new.is_available === false
      ) {
        setArtworks((prev) => prev.filter((a) => a.id !== payload.new.id));
      } else {
        // Otherwise update existing or add if new
        setArtworks((prev) => {
          const exists = prev.some((a) => a.id === payload.new.id);
          if (exists) {
            return prev.map((a) =>
              a.id === payload.new.id ? { ...a, ...payload.new } : a
            );
          } else {
            return [payload.new, ...prev];
          }
        });
      }
    }
  };

  // --- Refresh artworks stock state when order changes ---
  const refreshStockState = async () => {
    const { data, error } = await supabase
      .from("artworks")
      .select("*")
      .eq("is_available", true);

    if (error) {
      console.error("Failed to refresh stock state:", error);
      return;
    }

    setArtworks((data || []).filter((a) => a.stock_quantity > 0));
  };

  return (
    <div className="min-h-screen bg-background">
      <Navbar />

      {/* Hero Section */}
      <section className="relative overflow-hidden bg-gradient-to-br from-primary/10 via-secondary/10 to-accent/10 py-20">
        <div className="container relative z-10">
          <div className="mx-auto max-w-3xl text-center">
            <h1 className="mb-6 bg-gradient-to-r from-primary via-secondary to-accent bg-clip-text text-5xl font-bold text-transparent md:text-6xl">
              Discover Unique Artworks
            </h1>
            <p className="mb-8 text-xl text-muted-foreground">
              Connect with talented artists and find the perfect piece for your collection
            </p>
            <div className="flex flex-wrap justify-center gap-4">
              <Button
                size="lg"
                className="shadow-[var(--shadow-artwork)]"
                onClick={() =>
                  document.getElementById("featured-artworks")?.scrollIntoView({
                    behavior: "smooth",
                    block: "start",
                  })
                }
              >
                Start Exploring
              </Button>
              <Button asChild size="lg" variant="outline">
                <Link to="/custom-art">Request Custom Art</Link>
              </Button>
            </div>
          </div>
        </div>
      </section>

      {/* Features Section */}
      <section className="py-16 bg-muted/30">
        <div className="container">
          <div className="grid gap-8 md:grid-cols-3">
            <FeatureCard
              icon={<Palette className="h-8 w-8 text-primary" />}
              title="Curated Collection"
              text="Browse through carefully selected artworks from talented artists"
            />
            <FeatureCard
              icon={<Sparkles className="h-8 w-8 text-secondary" />}
              title="Custom Creations"
              text="Request personalized artwork tailored to your vision"
            />
            <FeatureCard
              icon={<Shield className="h-8 w-8 text-accent" />}
              title="Secure Platform"
              text="Safe and secure transactions for buyers and artists"
            />
          </div>
        </div>
      </section>

      {/* Buy with Confidence Section */}
      <section className="py-16 bg-primary/5">
        <div className="container">
          <div className="mx-auto max-w-3xl text-center">
            <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-primary/10">
              <Banknote className="h-8 w-8 text-primary" />
            </div>
            <h2 className="mb-4 text-3xl font-bold">Buy with Confidence</h2>
            <p className="text-xl text-muted-foreground">
              For custom art requests, we use a secure split-payment system to protect both you and the artist.
            </p>
            <div className="mt-8 grid gap-6 md:grid-cols-2">
              <PaymentCard
                title="70% Advance"
                text="Pay 70% upfront to book the artist and get your custom creation started."
              />
              <PaymentCard
                title="30% on Delivery"
                text="Pay the remaining 30% only after you approve the final artwork and it's ready for delivery."
              />
            </div>
          </div>
        </div>
      </section>

      {/* Artworks Gallery */}
      <section id="featured-artworks" className="py-16 scroll-mt-20">
        <div className="container">
          <h2 className="mb-8 text-center text-3xl font-bold">Featured Artworks</h2>

          {loading ? (
            <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {[...Array(8)].map((_, i) => (
                <div key={i} className="h-96 animate-pulse rounded-lg bg-muted" />
              ))}
            </div>
          ) : artworks.length === 0 ? (
            <div className="py-12 text-center">
              <p className="text-xl text-muted-foreground">No artworks available yet</p>
              <p className="mt-2 text-muted-foreground">Check back soon for amazing art!</p>
            </div>
          ) : (
            <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {artworks.map((artwork) => (
                <ArtworkCard
                  key={artwork.id}
                  id={artwork.id}
                  title={artwork.title}
                  description={artwork.description}
                  price={artwork.price}
                  imageUrl={artwork.image_url}
                  artistId={artwork.artist_id}
                  stockQuantity={artwork.stock_quantity}
                  onAddToCart={fetchArtworks}
                />
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};

// --- Helper Components ---
const FeatureCard = ({
  icon,
  title,
  text,
}: {
  icon: React.ReactNode;
  title: string;
  text: string;
}) => (
  <div className="text-center">
    <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-primary/10">
      {icon}
    </div>
    <h3 className="mb-2 text-xl font-semibold">{title}</h3>
    <p className="text-muted-foreground">{text}</p>
  </div>
);

const PaymentCard = ({
  title,
  text,
}: {
  title: string;
  text: string;
}) => (
  <div className="rounded-lg border bg-background p-6 shadow-sm">
    <h3 className="text-2xl font-semibold text-primary">{title}</h3>
    <p className="mt-2 text-muted-foreground">{text}</p>
  </div>
);

export default Index;
