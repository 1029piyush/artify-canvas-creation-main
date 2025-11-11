// ArtistDashboard.tsx
import { useEffect, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import Navbar from "@/components/Navbar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Upload, Trash2, Package, CheckCircle, LogOut } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { z } from "zod";

const artworkSchema = z.object({
  title: z.string().min(3),
  description: z.string().min(10),
  price: z.number().min(1),
  category: z.string().optional(),
});

interface Artwork {
  id: string;
  artist_id?: string;
  title: string;
  description?: string | null;
  price: number;
  image_url: string;
  category?: string | null;
  created_at?: string;
}

interface OrderRecord {
  id: string;
  buyer_id: string;
  artwork_id: string;
  artist_id?: string;
  quantity: number;
  total_price: number;
  status: string;
  created_at: string;
  delivery_address_id?: string | null;
  // artwork fields returned via nested select (if available)
  artwork?: { title?: string; image_url?: string; artist_id?: string } | null;
  // resolved fields (filled by client)
  buyer?: { email?: string; full_name?: string } | null;
  delivery_address?: { full_name?: string; phone?: string; address_line1?: string; city?: string; state?: string; postal_code?: string } | null;
}

interface CustomRequestRecord {
  id: string;
  buyer_id: string;
  artist_id?: string | null;
  title: string;
  description: string;
  budget?: number | null;
  status?: string;
  created_at?: string;
  updated_at?: string | null;
  buyer?: { email?: string; full_name?: string } | null;
}

const BUCKET = "artworks"; // your storage bucket

const ArtistDashboard = () => {
  const navigate = useNavigate();
  const { toast } = useToast();

  const [userId, setUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [artworks, setArtworks] = useState<Artwork[]>([]);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [customRequests, setCustomRequests] = useState<CustomRequestRecord[]>([]);
  const [acceptedRequests, setAcceptedRequests] = useState<CustomRequestRecord[]>([]);

  // upload form state
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [formData, setFormData] = useState({ title: "", description: "", price: "", category: "" });
  const [submitting, setSubmitting] = useState(false);

  // realtime channel ref
  const [channel, setChannel] = useState<any | null>(null);

  useEffect(() => {
    init();
    return () => {
      if (channel) {
        try {
          supabase.removeChannel(channel);
        } catch (e) {
          // ignore
        }
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const init = async () => {
    setLoading(true);
    const { data } = await supabase.auth.getSession();
    const session = (data as any)?.session ?? null;
    if (!session) {
      navigate("/auth");
      return;
    }

    // check profile user_type (profiles table)
    const { data: profileData, error: profileError } = await supabase
      .from("profiles")
      .select("user_type")
      .eq("id", session.user.id)
      .single();

    if (profileError || profileData?.user_type !== "artist") {
      toast({ title: "Access Denied", description: "Only artists can access this page", variant: "destructive" });
      navigate("/");
      return;
    }

    setUserId(session.user.id);

    // fetch initial datasets
    await fetchAll(session.user.id);

    // subscribe realtime changes
    subscribeRealtime(session.user.id);

    setLoading(false);
  };

  // Fetch everything needed
  const fetchAll = async (uid: string) => {
    setLoading(true);
    await Promise.all([fetchArtworks(uid), fetchOrders(uid), fetchCustomRequests(uid)]);
    setLoading(false);
  };

  // -------------------------
  // Artworks
  // -------------------------
  const fetchArtworks = async (uid: string) => {
    try {
      const { data, error } = await supabase
        .from("artworks")
        .select("*")
        .eq("artist_id", uid)
        .order("created_at", { ascending: false });

      if (error) throw error;
      setArtworks((data || []) as Artwork[]);
    } catch (e) {
      console.error("fetchArtworks", e);
      toast({ title: "Error", description: "Failed to load artworks", variant: "destructive" });
    }
  };

  // -------------------------
  // Orders
  // -------------------------
  const fetchOrders = async (uid: string) => {
    try {
      // fetch orders for this artist (include artwork nested if possible)
      const { data, error } = await supabase
        .from("orders")
        .select(`
          id,
          buyer_id,
          artwork_id,
          artist_id,
          quantity,
          total_price,
          status,
          created_at,
          delivery_address_id,
          artwork:artworks(title, image_url)
        `)
        .eq("artist_id", uid)
        .order("created_at", { ascending: false });

      if (error) throw error;

      const ordersData = (data || []) as OrderRecord[];

      // collect buyer ids and delivery address ids to fetch profiles & addresses in one call
      const buyerIds = Array.from(new Set(ordersData.map((o) => o.buyer_id).filter(Boolean)));
      const addressIds = Array.from(new Set(ordersData.map((o) => o.delivery_address_id).filter(Boolean) as any));

      // fetch buyer profiles from profiles table
      let profilesMap: Record<string, { email?: string; full_name?: string }> = {};
      if (buyerIds.length > 0) {
        const { data: profiles } = await supabase
          .from("profiles")
          .select("id, email, full_name")
          .in("id", buyerIds);
        (profiles || []).forEach((p: any) => (profilesMap[p.id] = { email: p.email, full_name: p.full_name }));
      }

      // fetch delivery addresses if exist
      let addressMap: Record<string, any> = {};
      if (addressIds.length > 0) {
        const { data: addrs } = await supabase
          .from("delivery_addresses")
          .select("id, full_name, phone, address_line1, address_line2, city, state, postal_code, country")
          .in("id", addressIds);
        (addrs || []).forEach((a: any) => (addressMap[a.id] = a));
      }

      // attach buyer & address info
      const resolved = ordersData.map((o) => ({
        ...o,
        buyer: profilesMap[o.buyer_id] ?? null,
        delivery_address: o.delivery_address_id ? addressMap[o.delivery_address_id] ?? null : null,
      }));

      setOrders(resolved);
    } catch (e) {
      console.error("fetchOrders", e);
      toast({ title: "Error", description: "Failed to load orders", variant: "destructive" });
    }
  };

  // -------------------------
  // Custom Requests
  // -------------------------
  const fetchCustomRequests = async (uid: string) => {
    try {
      // fetch all requests (we'll split to pending vs accepted by client)
      const { data, error } = await supabase
        .from("custom_requests")
        .select("*")
        .order("created_at", { ascending: false });

      if (error) throw error;

      const rows = (data || []) as CustomRequestRecord[];

      // collect buyer ids to resolve profiles
      const buyerIds = Array.from(new Set(rows.map((r) => r.buyer_id).filter(Boolean)));
      let profilesMap: Record<string, { email?: string; full_name?: string }> = {};
      if (buyerIds.length > 0) {
        const { data: profiles } = await supabase
          .from("profiles")
          .select("id, email, full_name")
          .in("id", buyerIds);
        (profiles || []).forEach((p: any) => (profilesMap[p.id] = { email: p.email, full_name: p.full_name }));
      }

      // annotate buyer
      const annotated = rows.map((r) => ({
        ...r,
        buyer: profilesMap[r.buyer_id] ?? null,
      }));

      // pending requests (visible to all artists)
      const pending = annotated.filter((r) => (r.status ?? "pending") === "pending" && !r.artist_id);
      // accepted by this artist
      const accepted = annotated.filter((r) => r.artist_id === uid && (r.status ?? "") === "accepted");

      setCustomRequests(pending);
      setAcceptedRequests(accepted);
    } catch (e) {
      console.error("fetchCustomRequests", e);
      toast({ title: "Error", description: "Failed to load custom requests", variant: "destructive" });
    }
  };

  // -------------------------
  // Accept custom request
  // -------------------------
  const acceptRequest = async (requestId: string) => {
    if (!userId) return;
    setSubmitting(true);
    try {
      // Concurrency safe update — only update if still unassigned
      const { data, error } = await supabase
        .from("custom_requests")
        .update({ artist_id: userId, status: "accepted", updated_at: new Date().toISOString() })
        .eq("id", requestId)
        .is("artist_id", null)
        .select("id");

      if (error) throw error;

      // if nothing returned, it means someone else accepted it first
      if (!data || (Array.isArray(data) && data.length === 0)) {
        toast({ title: "Already taken", description: "This request was accepted by another artist.", variant: "destructive" });
        // refresh requests
        if (userId) fetchCustomRequests(userId);
        return;
      }

      toast({ title: "Accepted", description: "You accepted the request. Buyer will be notified." });
      if (userId) fetchCustomRequests(userId);
    } catch (e) {
      console.error("acceptRequest", e);
      toast({ title: "Error", description: "Failed to accept request", variant: "destructive" });
    } finally {
      setSubmitting(false);
    }
  };

  // -------------------------
  // Upload artwork
  // -------------------------
  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      setImageFile(e.target.files[0]);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userId) return;

    if (!imageFile) {
      toast({ title: "Error", description: "Please select an image", variant: "destructive" });
      return;
    }

    try {
      const validated = artworkSchema.parse({ ...formData, price: parseFloat(formData.price) });
      setSubmitting(true);

      // upload
      const ext = imageFile.name.split(".").pop();
      const filename = `${userId}-${Date.now()}.${ext}`;
      const path = `${filename}`; // root of bucket
      const { error: uploadError } = await supabase.storage.from(BUCKET).upload(path, imageFile);

      if (uploadError) throw uploadError;

      // get public url
      const publicResp = await supabase.storage.from(BUCKET).getPublicUrl(path);
      // supabase client returns { data: { publicUrl } } or { publicUrl } depending on version; handle both:
      const publicUrl = (publicResp as any)?.data?.publicUrl ?? (publicResp as any)?.publicUrl ?? "";

      const { error: insertError } = await supabase.from("artworks").insert({
        artist_id: userId,
        title: validated.title,
        description: validated.description,
        price: validated.price,
        category: validated.category || null,
        image_url: publicUrl,
        is_available: true,
      });

      if (insertError) throw insertError;

      toast({ title: "Success", description: "Artwork uploaded" });
      setFormData({ title: "", description: "", price: "", category: "" });
      setImageFile(null);
      if (userId) fetchArtworks(userId);
    } catch (e) {
      console.error("handleSubmit", e);
      if (e instanceof z.ZodError) {
        toast({ title: "Validation error", description: e.errors[0].message, variant: "destructive" });
      } else {
        toast({ title: "Error", description: "Failed to upload artwork", variant: "destructive" });
      }
    } finally {
      setSubmitting(false);
    }
  };

  // -------------------------
  // Delete artwork
  // -------------------------
  const deleteArtwork = async (id: string) => {
    if (!userId) return;
    try {
      const { error } = await supabase.from("artworks").delete().eq("id", id).eq("artist_id", userId);
      if (error) throw error;
      toast({ title: "Deleted", description: "Artwork removed" });
      fetchArtworks(userId);
    } catch (e) {
      console.error("deleteArtwork", e);
      toast({ title: "Error", description: "Failed to delete artwork", variant: "destructive" });
    }
  };

  // -------------------------
  // Realtime subscription
  // -------------------------
  const subscribeRealtime = (uid: string) => {
    try {
      const ch = supabase
        .channel(`artist-dashboard-${uid}`)
        .on("postgres_changes", { event: "*", schema: "public", table: "orders", filter: `artist_id=eq.${uid}` }, () => {
          fetchOrders(uid);
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "artworks", filter: `artist_id=eq.${uid}` }, () => {
          fetchArtworks(uid);
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "custom_requests" }, () => {
          fetchCustomRequests(uid);
        })
        .subscribe();

      setChannel(ch);
    } catch (e) {
      console.warn("subscribeRealtime failed", e);
    }
  };

  // -------------------------
  // Sign out
  // -------------------------
  const handleSignOut = async () => {
    await supabase.auth.signOut();
    navigate("/auth");
  };

  // -------------------------
  // Render
  // -------------------------
  if (loading) {
    return <div className="min-h-screen flex items-center justify-center">Loading Artist Dashboard...</div>;
  }

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <div className="container py-8">
        <div className="flex items-center justify-between mb-6">
          <h1 className="text-3xl font-bold">Artist Dashboard</h1>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={handleSignOut}>
              <LogOut className="mr-2 h-4 w-4" />
              Sign Out
            </Button>
          </div>
        </div>

        <Tabs defaultValue="upload" className="space-y-6">
          <TabsList>
            <TabsTrigger value="upload">Upload Artwork</TabsTrigger>
            <TabsTrigger value="artworks">My Artworks</TabsTrigger>
            <TabsTrigger value="orders">Orders</TabsTrigger>
            <TabsTrigger value="requests">Custom Requests</TabsTrigger>
          </TabsList>

          {/* Upload */}
          <TabsContent value="upload">
            <Card>
              <CardHeader>
                <CardTitle>Upload New Artwork</CardTitle>
                <CardDescription>Upload an image and set price & category.</CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleSubmit} className="space-y-4">
                  <div>
                    <Label>Artwork Image</Label>
                    <Input type="file" accept="image/*" onChange={handleImageChange} />
                    {imageFile && <p className="text-sm text-muted-foreground mt-2">{imageFile.name}</p>}
                  </div>

                  <div>
                    <Label>Title</Label>
                    <Input value={formData.title} onChange={(e) => setFormData({ ...formData, title: e.target.value })} required />
                  </div>

                  <div>
                    <Label>Description</Label>
                    <Textarea rows={4} value={formData.description} onChange={(e) => setFormData({ ...formData, description: e.target.value })} required />
                  </div>

                  <div className="grid md:grid-cols-2 gap-4">
                    <div>
                      <Label>Price (₹)</Label>
                      <Input type="number" step="0.01" value={formData.price} onChange={(e) => setFormData({ ...formData, price: e.target.value })} required />
                    </div>
                    <div>
                      <Label>Category</Label>
                      <Input value={formData.category} onChange={(e) => setFormData({ ...formData, category: e.target.value })} />
                    </div>
                  </div>

                  <Button type="submit" className="w-full" disabled={submitting}>
                    <Upload className="mr-2 h-4 w-4" />
                    {submitting ? "Uploading..." : "Upload Artwork"}
                  </Button>
                </form>
              </CardContent>
            </Card>
          </TabsContent>

          {/* My Artworks */}
          <TabsContent value="artworks">
            <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
              {artworks.map((a) => (
                <Card key={a.id}>
                  <CardContent className="p-0">
                    <img src={a.image_url} alt={a.title} className="aspect-square w-full object-cover rounded-t-lg" />
                    <div className="p-4 space-y-2">
                      <h3 className="font-semibold">{a.title}</h3>
                      <p className="text-sm text-muted-foreground line-clamp-2">{a.description}</p>
                      <p className="font-bold text-primary">₹{a.price.toFixed(2)}</p>
                      <Button variant="destructive" size="sm" className="w-full" onClick={() => deleteArtwork(a.id)}>
                        <Trash2 className="mr-2 h-4 w-4" /> Delete
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ))}
              {artworks.length === 0 && (
                <Card className="col-span-full">
                  <CardContent className="py-12 text-center">
                    <p className="text-muted-foreground">No artworks uploaded yet</p>
                  </CardContent>
                </Card>
              )}
            </div>
          </TabsContent>

          {/* Orders */}
          <TabsContent value="orders">
            <div className="space-y-4">
              {orders.length === 0 && (
                <Card>
                  <CardContent className="py-12 text-center">
                    <p className="text-muted-foreground">No orders yet</p>
                  </CardContent>
                </Card>
              )}
              {orders.map((o) => (
                <Card key={o.id} className="overflow-hidden">
                  <CardContent className="flex gap-4 p-4">
                    <img src={o.artwork?.image_url ?? ""} alt={o.artwork?.title ?? "Artwork"} className="h-20 w-20 rounded-lg object-cover" />
                    <div className="flex-1">
                      <h3 className="font-semibold">{o.artwork?.title ?? "Artwork"}</h3>
                      <p className="text-sm text-muted-foreground">Qty: {o.quantity} • ₹{o.total_price.toFixed(2)}</p>
                      <p className="text-sm">Status: <span className="capitalize font-medium">{o.status}</span></p>
                      {o.buyer && <p className="text-xs text-muted-foreground mt-1">Buyer: {o.buyer.full_name ?? o.buyer.email}</p>}
                      {o.delivery_address && (
                        <div className="text-xs text-muted-foreground mt-1">
                          <p>{o.delivery_address.full_name}</p>
                          <p>{o.delivery_address.address_line1} {o.delivery_address.city}</p>
                        </div>
                      )}
                    </div>
                    <Package className="h-8 w-8 text-muted-foreground" />
                  </CardContent>
                </Card>
              ))}
            </div>
          </TabsContent>

          {/* Custom Requests */}
          <TabsContent value="requests">
            <div className="space-y-6">
              <Card>
                <CardHeader>
                  <CardTitle>Pending Requests ({customRequests.length})</CardTitle>
                  <CardDescription>These are open requests posted by buyers. Accept to claim and contact the buyer.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {customRequests.length === 0 && <p className="text-muted-foreground text-center py-6">No pending requests available.</p>}
                  {customRequests.map((r) => (
                    <Card key={r.id} className="border-l-4 border-yellow-400">
                      <CardHeader className="p-4">
                        <div className="flex items-start justify-between">
                          <div>
                            <h3 className="font-semibold">{r.title}</h3>
                            <p className="text-sm text-muted-foreground mt-1 line-clamp-3">{r.description}</p>
                            <p className="text-sm font-medium text-primary mt-2">Budget: ₹{r.budget ?? "Not specified"}</p>
                            {r.buyer && <p className="text-xs text-muted-foreground mt-1">Buyer: {r.buyer.full_name ?? r.buyer.email}</p>}
                          </div>
                          <div className="flex-shrink-0">
                            <Button onClick={() => acceptRequest(r.id)} disabled={submitting}>
                              <CheckCircle className="mr-2 h-4 w-4" /> Accept
                            </Button>
                          </div>
                        </div>
                      </CardHeader>
                    </Card>
                  ))}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Accepted by You ({acceptedRequests.length})</CardTitle>
                  <CardDescription>Requests you have already accepted.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {acceptedRequests.length === 0 && <p className="text-muted-foreground text-center py-6">No accepted requests yet.</p>}
                  {acceptedRequests.map((r) => (
                    <Card key={r.id} className="border-l-4 border-green-500">
                      <CardHeader className="p-4">
                        <h3 className="font-semibold text-green-700">{r.title}</h3>
                        <p className="text-sm text-muted-foreground mt-1">{r.description}</p>
                        <p className="text-sm font-medium mt-1">Budget: ₹{r.budget ?? "N/A"}</p>
                        {r.buyer && (
                          <div className="mt-2 text-xs text-muted-foreground">
                            <p>Buyer: {r.buyer.full_name ?? "N/A"}</p>
                            <p>Email: {r.buyer.email}</p>
                          </div>
                        )}
                      </CardHeader>
                    </Card>
                  ))}
                </CardContent>
              </Card>
            </div>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
};

export default ArtistDashboard;
