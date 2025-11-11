// CustomArt.tsx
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
  artist_id: string | null;
  artist?: {
    full_name: string | null;
    email: string | null;
  } | null;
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

      // get artist profiles for accepted ones
      const artistIds = Array.from(new Set(rows.map((r) => r.artist_id).filter(Boolean)));
      let artistMap: Record<string, { full_name: string | null; email: string | null }> = {};
      if (artistIds.length > 0) {
        const { data: artists } = await supabase
          .from("profiles")
          .select("id, full_name, email")
          .in("id", artistIds);
        (artists || []).forEach((a: any) => (artistMap[a.id] = { full_name: a.full_name, email: a.email }));
      }

      const enriched = rows.map((r) => ({
        ...r,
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
                requests.map((req) => (
                  <Card key={req.id} className="border-l-4" style={{ borderColor: req.status === "accepted" ? "#10B981" : "#F59E0B" }}>
                    <CardHeader className="p-4 flex flex-row items-center justify-between">
                      <div className="space-y-1">
                        <h3 className="font-semibold">{req.title}</h3>
                        <p className="text-sm text-muted-foreground">
                          Status: <span className="capitalize font-medium">{req.status}</span>
                        </p>
                      </div>
                      <span className="text-xs text-muted-foreground">
                        {new Date(req.created_at).toLocaleDateString()}
                      </span>
                    </CardHeader>
                    <CardContent className="p-4 pt-0 space-y-4">
                      <p className="text-sm">{req.description}</p>

                      {/* Accepted */}
                      {req.status === "accepted" && req.artist && (
                        <div className="p-3 bg-green-50/60 border border-green-200 rounded-lg space-y-2">
                          <div className="flex items-center gap-2 text-green-700">
                            <CheckCircle className="h-5 w-5" />
                            <h4 className="font-bold">Request Accepted!</h4>
                          </div>
                          <div className="flex items-center gap-2 mt-1 text-sm text-green-800">
                            <User className="h-4 w-4" />
                            <p>
                              Accepted by <span className="font-semibold">{req.artist.full_name ?? "Unknown Artist"}</span>
                              <br />
                              <span className="text-xs text-muted-foreground">{req.artist.email}</span>
                            </p>
                          </div>
                          <p className="text-xs text-green-700 mt-2">
                            The artist will contact you soon to discuss your custom piece.
                          </p>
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
                ))
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
};

export default CustomArt;
