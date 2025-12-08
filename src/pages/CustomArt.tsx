// src/pages/CustomArt.tsx
import { useEffect, useState, ChangeEvent } from "react";
import { useNavigate } from "react-router-dom";
import Navbar from "@/components/Navbar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { Loader2, Send, CheckCircle, User } from "lucide-react";
import { z } from "zod";

const customRequestSchema = z.object({
  title: z.string().min(3, "Title must be at least 3 characters"),
  description: z.string().min(20, "Description must be at least 20 characters"),
  budget: z.number().min(500, "Minimum budget is ₹500").optional(),
});

interface CustomRequest {
  id: string;
  title: string;
  description: string;
  budget: number | null;
  status: string;
  created_at: string;
  buyer_id: string;
  artist_id: string | null;
  artist_email?: string | null;
  artist?: {
    full_name: string | null;
    email?: string | null;
  } | null;
  payment_amount?: number | null;
  payment_status?: string | null;
  paid_at?: string | null;
  in_cart?: boolean | null;
}

const CustomArt = () => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [userId, setUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [requests, setRequests] = useState<CustomRequest[]>([]);
  const [formData, setFormData] = useState({ title: "", description: "", budget: "" });

  // keep realtime subscription reference
  const [channel, setChannel] = useState<any | null>(null);

  // track which request is being processed to prevent double clicks
  const [processingId, setProcessingId] = useState<string | null>(null);

  useEffect(() => {
    checkAuth();
    return () => {
      if (channel) {
        try {
          supabase.removeChannel(channel);
        } catch {
          // ignore
        }
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const checkAuth = async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
      navigate("/auth");
      return;
    }
    setUserId(session.user.id);
    await fetchRequests(session.user.id);
    subscribeRealtime(session.user.id);
  };

  const fetchRequests = async (uid: string) => {
    try {
      const { data, error } = await supabase
        .from("custom_requests")
        .select("*")
        .eq("buyer_id", uid)
        .order("created_at", { ascending: false });

      if (error) throw error;

      const rows = (data || []) as CustomRequest[];

      // get artist profiles for accepted ones (fallback)
      const artistIds = Array.from(new Set(rows.map((r) => r.artist_id).filter(Boolean)));
      let artistMap: Record<string, { full_name: string | null; email?: string | null }> = {};
      if (artistIds.length > 0) {
        const { data: artists } = await supabase
          .from("profiles")
          .select("id, full_name, email")
          .in("id", artistIds);
        (artists || []).forEach((a: any) => (artistMap[a.id] = { full_name: a.full_name, email: a.email }));
      }

      // prefer artist_email on request row, fallback to profiles table
      const enriched = rows.map((r) => ({
        ...r,
        artist_email: (r as any).artist_email ?? (r.artist_id ? artistMap[r.artist_id ?? ""]?.email ?? null : null),
        artist: r.artist_id ? artistMap[r.artist_id] ?? null : null,
      }));

      setRequests(enriched);
    } catch (error) {
      console.error("fetchRequests", error);
      toast({ title: "Error", description: "Failed to fetch requests", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  const subscribeRealtime = (uid: string) => {
    try {
      const ch = supabase
        .channel(`buyer-custom-requests-${uid}`)
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "custom_requests", filter: `buyer_id=eq.${uid}` },
          () => fetchRequests(uid)
        )
        .subscribe();
      setChannel(ch);
    } catch (e) {
      console.warn("Realtime subscription failed", e);
    }
  };

  const handleChange = (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userId) return;

    try {
      const validated = customRequestSchema.parse({
        ...formData,
        budget: formData.budget ? parseFloat(formData.budget) : undefined,
      });

      setSubmitting(true);

      const { error } = await supabase.from("custom_requests").insert({
        buyer_id: userId,
        title: validated.title,
        description: validated.description,
        budget: validated.budget,
        status: "pending",
      });

      if (error) throw error;

      toast({
        title: "Success",
        description: "Your custom artwork request has been submitted. Artists will be notified!",
      });

      setFormData({ title: "", description: "", budget: "" });
      fetchRequests(userId);
    } catch (error) {
      let message = "Failed to submit request.";
      if (error instanceof z.ZodError) message = error.errors[0].message;
      else message = (error as Error).message;
      toast({ title: "Error", description: message, variant: "destructive" });
    } finally {
      setSubmitting(false);
    }
  };

  //
  // ===== Helpers: create artwork, add to cart, finalize flow =====
  //

  // create or return existing artwork row linked to custom_request_id
  async function findOrCreateArtworkFromCustom(req: CustomRequest) {
    // 1) try to find existing artwork linked to this custom request
    try {
      const { data: existing } = await supabase
        .from("artworks")
        .select("*")
        .eq("custom_request_id", req.id)
        .limit(1)
        .maybeSingle();

      if (existing) return existing;
    } catch (e) {
      // continue to attempt create (some setups may not allow select due to policies)
    }

    // placeholder image to satisfy NOT NULL constraint on image_url
    const placeholderImage = "https://via.placeholder.com/800x600.png?text=Commission+Placeholder";

    const artworkRow = {
      title: `Custom - ${req.title ?? "Commission"}`,
      description: req.description ?? "",
      artist_id: req.artist_id ?? null,
      custom_request_id: req.id,
      price: req.budget ?? null,
      status: "commission",
      image_url: placeholderImage,
    };

    // 2) insert new artwork
    const { data, error } = await supabase
      .from("artworks")
      .insert(artworkRow)
      .select()
      .maybeSingle();

    if (error) {
      // bubble auth refresh errors to caller so they can redirect
      throw error;
    }
    return data;
  }

  // Add an artwork to cart_items (returns inserted or existing cart_item)
  async function addArtworkToCart(buyerId: string, artworkId: string, upfrontAmount: number) {
    const payload: any = {
      user_id: buyerId,
      artwork_id: artworkId,
      unit_price: upfrontAmount,
      quantity: 1,
      product_type: "artwork",
    };

    const { data: inserted, error } = await supabase
      .from("cart_items")
      .insert(payload)
      .select()
      .maybeSingle();

    if (error) {
      // try fetch existing item if duplicate
      const { data: existing, error: fetchErr } = await supabase
        .from("cart_items")
        .select("*")
        .eq("user_id", buyerId)
        .eq("artwork_id", artworkId)
        .limit(1)
        .maybeSingle();
      if (fetchErr) throw fetchErr;
      if (existing) return existing;
      throw error;
    }

    return inserted;
  }

  // Mark request as in_cart (optional) and navigate to cart
  const createArtworkAddToCartAndRedirect = async (req: CustomRequest) => {
    if (!userId) {
      navigate("/auth");
      return;
    }

    // compute 30% upfront
    const upfront = Math.round((req.budget ?? 0) * 0.3);

    // 1) find or create artwork row (prevents duplicates)
    const artwork = await findOrCreateArtworkFromCustom(req);
    if (!artwork || !artwork.id) throw new Error("Failed to create/find artwork for the commission");

    // 2) add artwork to cart with upfront unit_price
    const cartItem = await addArtworkToCart(userId, artwork.id, upfront);

    // 3) mark custom request as in_cart = true (optional)
    try {
      await supabase.from("custom_requests").update({ in_cart: true }).eq("id", req.id);
    } catch {
      // ignore non-critical error
    }

    // 4) redirect buyer to cart to complete payment
    navigate("/cart");
    toast({ title: "Added to cart", description: `Custom commission added. Pay ₹${upfront} at checkout.` });

    return { artwork, cartItem };
  };

  //
  // ===== Buyer Confirm & Pay (creates artwork, adds to cart, redirects to /cart) =====
  //
  const confirmAndPay = async (req: CustomRequest) => {
    if (!userId) {
      toast({ title: "Not signed in", description: "Please sign in to continue.", variant: "destructive" });
      navigate("/auth");
      return;
    }
    if (req.buyer_id !== userId) {
      toast({ title: "Unauthorized", description: "Only the buyer who placed the request can confirm.", variant: "destructive" });
      return;
    }
    if (req.status !== "accepted") {
      toast({ title: "Cannot Confirm", description: "This request hasn't been accepted by an artist.", variant: "destructive" });
      return;
    }

    try {
      setProcessingId(req.id);

      await createArtworkAddToCartAndRedirect(req);
      // we redirect to /cart inside the helper; state update will happen when cart page loads
    } catch (err: any) {
      const msg = err?.message ?? String(err);
      // handle expired session
      if (msg.includes("Invalid Refresh Token") || msg.includes("Refresh Token Not Found") || err?.status === 401) {
        try { await supabase.auth.signOut(); } catch {}
        navigate("/auth");
        return;
      }

      console.error("confirmAndPay error", err);
      toast({ title: "Failed", description: err.message || "Could not add commission to cart", variant: "destructive" });
    } finally {
      setProcessingId(null);
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <div className="container py-8">
        <h1 className="mb-8 text-3xl font-bold">Custom Artwork Request</h1>

        <div className="grid gap-8 lg:grid-cols-2">
          {/* Column 1: Submission Form */}
          <Card>
            <CardHeader>
              <CardTitle>Submit a New Request</CardTitle>
              <CardDescription>Describe the masterpiece you want to commission.</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="title">Title / Theme</Label>
                  <Input id="title" name="title" value={formData.title} onChange={handleChange} required />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="description">Detailed Description</Label>
                  <Textarea id="description" name="description" value={formData.description} onChange={handleChange} rows={5} required />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="budget">Your Budget (₹)</Label>
                  <Input id="budget" name="budget" type="number" min="500" placeholder="e.g., 5000" value={formData.budget} onChange={handleChange} />
                  <p className="text-xs text-muted-foreground">Min. recommended budget is ₹500.</p>
                </div>
                <Button type="submit" className="w-full" disabled={submitting}>
                  {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  <Send className="mr-2 h-4 w-4" />
                  Submit Request
                </Button>
              </form>
            </CardContent>
          </Card>

          {/* Column 2: Status + Notifications */}
          <Card>
            <CardHeader>
              <CardTitle>Your Active Requests ({requests.length})</CardTitle>
            </CardHeader>
            <CardContent className="space-y-6">
              {loading ? (
                <div className="h-40 w-full animate-pulse bg-muted rounded-lg" />
              ) : requests.length === 0 ? (
                <p className="text-muted-foreground text-center py-8">You have no active custom requests.</p>
              ) : (
                requests.map((req) => {
                  const isBuyer = req.buyer_id === userId;
                  const artistEmailToShow = req.artist_email ?? req.artist?.email ?? "Email not available";
                  const artistNameToShow = req.artist?.full_name ?? "Artist";
                  return (
                    <Card key={req.id} className="border-l-4" style={{ borderColor: req.status === "accepted" ? "#10B981" : "#F59E0B" }}>
                      <CardHeader className="p-4 flex flex-row items-center justify-between">
                        <div className="space-y-1">
                          <h3 className="font-semibold">{req.title}</h3>
                          <p className="text-sm text-muted-foreground">
                            Status: <span className="capitalize font-medium">{req.status}</span>
                          </p>
                        </div>
                        <span className="text-xs text-muted-foreground">{new Date(req.created_at).toLocaleDateString()}</span>
                      </CardHeader>
                      <CardContent className="p-4 pt-0 space-y-4">
                        <p className="text-sm">{req.description}</p>

                        {/* Accepted */}
                        {req.status === "accepted" && (
                          <div className="p-3 bg-green-50/60 border border-green-200 rounded-lg space-y-2">
                            <div className="flex items-center gap-2 text-green-700">
                              <CheckCircle className="h-5 w-5" />
                              <h4 className="font-bold">Request Accepted!</h4>
                            </div>
                            <div className="flex items-center gap-2 mt-1 text-sm text-green-800">
                              <User className="h-4 w-4" />
                              <div>
                                <p>
                                  Accepted by <span className="font-semibold">{artistNameToShow}</span>
                                  <br />
                                  <span className="text-xs text-muted-foreground">{artistEmailToShow}</span>
                                </p>
                              </div>
                            </div>
                            <p className="text-xs text-green-700 mt-2">The artist will contact you soon to discuss your custom piece.</p>

                            {/* Confirm & Pay (creates artwork -> adds to cart -> redirect to /cart) */}
                            {isBuyer && (
                              <div className="mt-3">
                                <p className="text-sm">Pay 70% upfront to confirm the commission: ₹{Math.round((req.budget ?? 0) * 0.3)}</p>
                                <Button
                                  onClick={() => confirmAndPay(req)}
                                  className="mt-2"
                                  disabled={processingId === req.id}
                                >
                                  {processingId === req.id ? (
                                    <>
                                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                      Processing...
                                    </>
                                  ) : (
                                    `Confirm & Pay ₹${Math.round((req.budget ?? 0) * 0.3)}`
                                  )}
                                </Button>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Paid */}
                        {req.status === "paid" && (
                          <div className="p-3 bg-green-50/60 border border-green-200 rounded-lg">
                            <p className="text-sm font-medium">Payment completed: ₹{req.payment_amount ?? Math.round((req.budget ?? 0) * 0.3)}</p>
                            <p className="text-xs text-muted-foreground">
                              Artist: {artistNameToShow} — {artistEmailToShow}
                            </p>
                            <p className="text-xs text-muted-foreground">You can expect the artist to start work now.</p>
                          </div>
                        )}

                        {/* Pending */}
                        {req.status === "pending" && (
                          <div className="p-2 bg-yellow-50/50 border border-yellow-200 rounded-lg text-sm text-yellow-700">
                            Waiting for an artist to claim this request...
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  );
                })
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
};

export default CustomArt;
