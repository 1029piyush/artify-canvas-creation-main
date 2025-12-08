import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import Navbar from "@/components/Navbar";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button"; 
import { supabase } from "@/integrations/supabase/client";
import { MessageSquare, CreditCard, Clock } from "lucide-react";

// Import your existing Payment Modal
// ⚠️ CHECK THIS PATH: adjusting it to where your file is located
import DummyPaymentGateway from "@/components/DummyPaymentGateway"; 

interface CustomRequest {
  id: string;
  title: string;
  description: string;
  budget: number | null;
  status: string;
  created_at: string;
  buyer_id: string; // Added this to help with refetching
  artist_id: string | null;
}

const BuyerRequests = () => {
  const navigate = useNavigate();
  const [requests, setRequests] = useState<CustomRequest[]>([]);
  
  // New State for handling the Payment Modal
  const [isPaymentOpen, setIsPaymentOpen] = useState(false);
  const [selectedRequest, setSelectedRequest] = useState<CustomRequest | null>(null);

  useEffect(() => {
    checkAuth();
  }, []);

  const checkAuth = async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
      navigate('/auth');
      return;
    }
    fetchRequests(session.user.id);
  };

  const fetchRequests = async (userId: string) => {
    const { data } = await supabase
      .from('custom_requests')
      .select('*')
      .eq('buyer_id', userId)
      .order('created_at', { ascending: false });

    if (data) {
      // @ts-ignore
      setRequests(data);
    }
  };

  // 1. Handle "Pay Advance" Button Click
  const handlePayClick = (request: CustomRequest) => {
    setSelectedRequest(request);
    setIsPaymentOpen(true);
  };

  // 2. The Logic to run when Payment is Successful
  // This is passed to your DummyPaymentGateway
  const handlePaymentSubmit = async () => {
    if (!selectedRequest) return;

    // A. Update Supabase: Change status to 'in_progress'
    const { error } = await supabase
      .from('custom_requests')
      .update({ 
        status: 'in_progress', 
        // payment_status: 'advance_paid' // Uncomment if you have this column
      })
      .eq('id', selectedRequest.id);

    // B. Handle Error (The Modal catches this and shows the red error toast)
    if (error) {
      throw new Error(error.message); 
    }

    // C. Refresh the list to show the new status immediately
    await fetchRequests(selectedRequest.buyer_id);
  };

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      
      <div className="container py-8">
        <h1 className="mb-8 text-3xl font-bold">My Custom Art Requests</h1>

        <div className="space-y-4">
          {requests.map((request) => (
            <Card key={request.id}>
              <CardContent className="p-6 space-y-3">
                
                {/* Header Section */}
                <div className="flex items-start justify-between">
                  <div className="flex items-start gap-3">
                    <MessageSquare className="h-6 w-6 text-primary mt-1" />
                    <div className="space-y-1">
                      <h3 className="font-semibold text-lg">{request.title}</h3>
                      <p className="text-sm text-muted-foreground">{request.description}</p>
                    </div>
                  </div>
                  <span className={`text-xs px-3 py-1 rounded-full capitalize ${
                    request.status === 'accepted' ? 'bg-green-100 text-green-800' : 
                    request.status === 'in_progress' ? 'bg-blue-100 text-blue-800' : 
                    'bg-secondary'
                  }`}>
                    {request.status.replace('_', ' ')}
                  </span>
                </div>
                
                {/* Details Grid */}
                <div className="grid grid-cols-2 gap-4 pt-3 border-t">
                  <div>
                    <p className="text-xs text-muted-foreground">Budget</p>
                    <p className="font-bold text-primary">
                      {request.budget ? `₹${request.budget.toFixed(2)}` : 'Not specified'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Date</p>
                    <p className="font-medium">
                      {new Date(request.created_at).toLocaleDateString()}
                    </p>
                  </div>
                </div>

                {/* --- PAYMENT ACTION AREA --- */}
                {request.artist_id && request.status === 'accepted' && (
                  <div className="mt-4 p-4 bg-primary/5 border border-primary/20 rounded-lg flex flex-col sm:flex-row justify-between items-center gap-4">
                    <div>
                      <p className="text-sm font-medium text-primary">
                         Artist accepted! Advance required.
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Pay 30% to start the work.
                      </p>
                    </div>
                    
                    <Button 
                      onClick={() => handlePayClick(request)}
                      className="w-full sm:w-auto gap-2"
                    >
                      <CreditCard className="w-4 h-4" />
                      Pay ₹{( (request.budget || 0) * 0.30 ).toFixed(0)}
                    </Button>
                  </div>
                )}

                {/* --- WORK IN PROGRESS INDICATOR --- */}
                {request.status === 'in_progress' && (
                   <div className="mt-4 p-3 bg-blue-50 text-blue-700 rounded-md text-sm flex items-center gap-2">
                     <Clock className="w-4 h-4" />
                     Advance paid. Artist is working on your piece.
                   </div>
                )}

              </CardContent>
            </Card>
          ))}

          {requests.length === 0 && (
            <Card>
              <CardContent className="py-12 text-center text-muted-foreground">
                No custom requests yet
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      {/* THE PAYMENT MODAL 
        It sits here invisibly until we open it.
        It reuses your exact existing component.
      */}
      <DummyPaymentGateway 
        isOpen={isPaymentOpen}
        onOpenChange={setIsPaymentOpen}
        amount={selectedRequest ? (selectedRequest.budget || 0) * 0.30 : 0}
        onSubmit={handlePaymentSubmit} 
      />

    </div>
  );
};

export default BuyerRequests;