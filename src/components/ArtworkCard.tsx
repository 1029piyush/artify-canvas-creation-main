// ArtworkCard.tsx
import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ShoppingCart } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { ArtworkPreviewModal } from "@/components/ui/artwork-preview-modal";

interface ArtworkCardProps {
  id: string;
  title: string;
  description?: string;
  price: number;
  imageUrl: string;
  artistId: string;
  stockQuantity: number;
  onAddToCart?: () => void;
}

const ArtworkCard = ({
  id,
  title,
  description,
  price,
  imageUrl,
  artistId,
  stockQuantity,
  onAddToCart,
}: ArtworkCardProps) => {
  const { toast } = useToast();
  const navigate = useNavigate();

  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setIsAuthenticated(!!session);
      setUserId(session?.user?.id ?? null);
    });
  }, []);

  // returns true if added successfully, false otherwise
  const handleAddToCart = async (): Promise<boolean> => {
    if (!isAuthenticated) {
      toast({
        title: "Sign in required",
        description: "Please sign in to add items to cart",
        variant: "destructive",
      });
      return false;
    }

    if (userId === artistId) {
      toast({
        title: "Cannot add own artwork",
        description: "You cannot add your own artwork to cart",
        variant: "destructive",
      });
      return false;
    }

    if (stockQuantity <= 0) {
      toast({
        title: "Out of stock",
        description: "This artwork is currently out of stock",
        variant: "destructive",
      });
      return false;
    }

    setAdding(true);
    try {
      // check existing cart item
      const { data: existingCartItem, error: fetchError } = await supabase
        .from("cart_items")
        .select("quantity")
        .eq("user_id", userId)
        .eq("artwork_id", id)
        .single();

      // If fetch error that's not "no rows", show toast (PGRST116 is "no rows", client libs vary)
      if (fetchError && fetchError.code !== "PGRST116") {
        console.error("Cart fetch error:", fetchError);
        toast({
          title: "Error",
          description: "Failed to check cart. Please try again.",
          variant: "destructive",
        });
        return false;
      }

      if (existingCartItem) {
        // existing quantity present
        const currentQty = existingCartItem.quantity ?? 0;
        if (currentQty >= stockQuantity) {
          toast({
            title: "Maximum quantity reached",
            description: "You cannot add more of this artwork to your cart",
            variant: "destructive",
          });
          return false;
        }

        const { error: updateError } = await supabase
          .from("cart_items")
          .update({ quantity: currentQty + 1 })
          .eq("user_id", userId)
          .eq("artwork_id", id);

        if (updateError) {
          console.error("Cart update error:", updateError);
          toast({
            title: "Error",
            description: "Failed to update cart. Please try again.",
            variant: "destructive",
          });
          return false;
        }
      } else {
        const { error: insertError } = await supabase
          .from("cart_items")
          .insert([
            {
              user_id: userId,
              artwork_id: id,
              quantity: 1,
            },
          ]);

        if (insertError) {
          console.error("Cart insert error:", insertError);
          toast({
            title: "Error",
            description: "Failed to add to cart. Please try again.",
            variant: "destructive",
          });
          return false;
        }
      }

      toast({
        title: "Success",
        description: "Added to cart successfully",
      });

      // notify parent to refresh if handler provided
      onAddToCart?.();
      return true;
    } catch (err) {
      console.error("handleAddToCart", err);
      toast({
        title: "Error",
        description: "An unexpected error occurred.",
        variant: "destructive",
      });
      return false;
    } finally {
      setAdding(false);
    }
  };

  const handleBuyNow = async (e?: React.SyntheticEvent) => {
    if (e) e.stopPropagation();
    const ok = await handleAddToCart();
    if (ok) {
      // navigate to cart page using react-router
      navigate("/cart");
    }
  };

  return (
    <>
      <Card className="overflow-hidden group cursor-pointer transition-transform duration-300 hover:scale-[1.02]">
        <CardContent
          className="p-0"
          onClick={() => setIsPreviewOpen(true)}
          role="button"
          aria-label={`Open preview for ${title}`}
        >
          <div className="relative aspect-square">
            <img
              src={imageUrl}
              alt={title}
              className={`object-cover w-full h-full transition-all duration-300 group-hover:scale-105 ${
                stockQuantity <= 0 ? "grayscale filter blur-sm" : ""
              }`}
            />
            <div className="absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-colors duration-300" />

            {stockQuantity <= 0 && (
              <Badge
                variant="destructive"
                className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-base"
              >
                Out of Stock
              </Badge>
            )}
          </div>
        </CardContent>

        <CardFooter className="flex flex-col gap-4 p-4">
          <div className="w-full">
            <h3 className="font-semibold text-lg line-clamp-1">{title}</h3>
            {description && (
              <p className="text-sm text-muted-foreground line-clamp-2 mt-1">{description}</p>
            )}
            <div className="flex items-center justify-between mt-2">
              <p className="font-bold text-xl text-primary">₹{price.toFixed(2)}</p>
              <p className={`text-sm font-medium ${stockQuantity > 0 ? "text-muted-foreground" : "text-red-500 font-bold"}`}>
                {stockQuantity > 0 ? `${stockQuantity} in stock` : "Out of Stock"}
              </p>
            </div>
          </div>

          {userId === artistId ? (
            <p className="text-sm text-muted-foreground w-full text-center">Your artwork</p>
          ) : (
            <div className="grid grid-cols-2 gap-2 w-full">
              <Button
                variant="outline"
                onClick={async (e) => {
                  e.stopPropagation();
                  await handleAddToCart();
                }}
                disabled={stockQuantity <= 0 || adding}
              >
                <ShoppingCart className="mr-2 h-4 w-4" />
                Add to Cart
              </Button>

              <Button
                onClick={handleBuyNow}
                disabled={stockQuantity <= 0 || adding}
              >
                {adding ? "Adding..." : "Buy Now"}
              </Button>
            </div>
          )}
        </CardFooter>
      </Card>

      <ArtworkPreviewModal
        artwork={{
          id,
          title,
          description,
          price,
          imageUrl,
          artistId,
          stockQuantity,
        }}
        isOpen={isPreviewOpen}
        onClose={() => setIsPreviewOpen(false)}
        onAddToCart={async () => {
          const ok = await handleAddToCart();
          if (ok) setIsPreviewOpen(false);
        }}
        onBuyNow={async () => {
          const ok = await handleAddToCart();
          if (ok) navigate("/cart");
        }}
        isOwnArtwork={userId === artistId}
      />
    </>
  );
};

export default ArtworkCard;
