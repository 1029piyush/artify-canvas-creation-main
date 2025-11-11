import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import Navbar from "@/components/Navbar";
import {
  Card,
  CardContent,
  CardHeader,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Package, Calendar, DollarSign, User, Mail, Image } from "lucide-react";

interface OrderItem {
  id: string;
  artwork_id: string;
  artist_id: string;
  buyer_id: string;
  total_price: number;
  quantity: number;
  status: string;
  created_at: string;
  artworks: {
    title: string;
    image_url: string;
    profiles: {
      full_name: string;
      email: string;
    };
  };
}

const Orders = () => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    checkAuthAndFetchOrders();
  }, []);

  const checkAuthAndFetchOrders = async () => {
    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (!session) {
      navigate("/auth");
      return;
    }

    // Fetch orders where logged-in user is the BUYER
    await fetchOrders(session.user.id);
  };

  const fetchOrders = async (buyerId: string) => {
    try {
      setLoading(true);

      // ✅ Fixed: join artist info through artworks → profiles
      const { data, error } = await supabase
        .from("orders")
        .select(`
          id,
          artwork_id,
          artist_id,
          buyer_id,
          total_price,
          quantity,
          status,
          created_at,
          artworks (
            title,
            image_url,
            profiles (
              full_name,
              email
            )
          )
        `)
        .eq("buyer_id", buyerId)
        .order("created_at", { ascending: false });

      if (error) throw error;

      console.log("Fetched buyer orders:", data);
      setOrders(data as any);
    } catch (error) {
      console.error("Error fetching buyer orders:", error);
      toast({
        title: "Error",
        description: "Could not fetch your orders — please try again.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case "pending":
        return "bg-yellow-500/20 text-yellow-700 dark:text-yellow-400 border-yellow-500/30";
      case "completed":
        return "bg-green-500/20 text-green-700 dark:text-green-400 border-green-500/30";
      case "cancelled":
        return "bg-red-500/20 text-red-700 dark:text-red-400 border-red-500/30";
      default:
        return "bg-muted";
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <Navbar />

      <main className="container py-8 px-4 animate-fade-in">
        <div className="mb-8 text-center">
          <h1 className="text-4xl font-bold bg-clip-text text-transparent bg-[image:var(--gradient-artify)] mb-2">
            My Orders
          </h1>
          <p className="text-muted-foreground">
            View all artworks you have purchased
          </p>
        </div>

        {loading ? (
          <div className="grid gap-6">
            {[1, 2, 3].map((i) => (
              <Card key={i} className="overflow-hidden">
                <CardContent className="p-6 flex gap-4">
                  <Skeleton className="h-24 w-24 rounded-lg" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-6 w-1/3" />
                    <Skeleton className="h-4 w-1/2" />
                    <Skeleton className="h-4 w-1/4" />
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        ) : orders.length === 0 ? (
          <Card className="border-dashed">
            <CardContent className="flex flex-col items-center justify-center py-16">
              <Image className="h-16 w-16 text-muted-foreground/50 mb-4" />
              <h3 className="text-xl font-semibold mb-2">No orders yet</h3>
              <p className="text-muted-foreground text-center mb-6">
                You haven’t purchased any artworks yet
              </p>
              <Button onClick={() => navigate("/")}>Explore Artworks</Button>
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-6">
            {orders.map((order) => (
              <Card
                key={order.id}
                className="overflow-hidden hover:shadow-[var(--shadow-hover)] transition-all duration-300 border-border/50"
              >
                <CardHeader className="bg-muted/30 pb-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <Calendar className="h-4 w-4" />
                      {new Date(order.created_at).toLocaleDateString("en-US", {
                        year: "numeric",
                        month: "long",
                        day: "numeric",
                      })}
                    </div>
                    <Badge className={getStatusColor(order.status)}>
                      {order.status.charAt(0).toUpperCase() +
                        order.status.slice(1)}
                    </Badge>
                  </div>
                </CardHeader>

                <CardContent className="p-6">
                  <div className="flex gap-6">
                    <img
                      src={order.artworks.image_url}
                      alt={order.artworks.title}
                      className="h-32 w-32 object-cover rounded-lg border border-border/50"
                    />

                    <div className="flex-1">
                      <h3 className="text-xl font-semibold mb-2">
                        {order.artworks.title}
                      </h3>

                      <div className="text-sm text-muted-foreground space-y-1 mb-3">
                        <div className="flex items-center gap-2">
                          <User className="h-4 w-4" />
                          <span>
                            <strong>Artist:</strong>{" "}
                            {order.artworks.profiles?.full_name || "Unknown"}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <Mail className="h-4 w-4" />
                          <span>
                            {order.artworks.profiles?.email || "No Email"}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-6 text-sm">
                        <div className="flex items-center gap-2">
                          <Package className="h-4 w-4 text-muted-foreground" />
                          <span>Quantity: {order.quantity}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <DollarSign className="h-4 w-4 text-muted-foreground" />
                          <span className="font-semibold text-lg">
                            ₹{order.total_price.toLocaleString()}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </main>
    </div>
  );
};

export default Orders;
