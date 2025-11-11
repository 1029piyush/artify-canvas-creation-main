import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Wallet, Landmark, CreditCard, Loader2, CheckCircle2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

interface DummyPaymentGatewayProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  amount: number;
  onSubmit: () => Promise<void>; // async handler (e.g. creates order + updates stock)
}

export const DummyPaymentGateway = ({
  isOpen,
  onOpenChange,
  amount,
  onSubmit,
}: DummyPaymentGatewayProps) => {
  const [isLoading, setIsLoading] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { toast } = useToast();

  // 🧠 Internal handler to simulate payment + trigger onSubmit
  const handleSubmit = async () => {
    setIsLoading(true);
    setError(null);

    try {
      await new Promise((res) => setTimeout(res, 800)); // small UX delay
      await onSubmit(); // run the passed-in order creation logic
      setIsSuccess(true);

      toast({
        title: "Payment Successful",
        description: "Your order has been placed successfully.",
      });

      // Auto-close modal after success
      setTimeout(() => {
        onOpenChange(false);
      }, 1500);
    } catch (err: any) {
      let message = err.message || "Something went wrong.";

      if (message.includes("Insufficient stock for:")) {
        message = message
          .split("ERROR: ")
          .pop()
          ?.split("CONTEXT:")[0]
          .trim() || message;
      }

      setError(message);
      toast({
        title: "Payment Failed",
        description: message,
        variant: "destructive",
      });
    } finally {
      setIsLoading(false);
    }
  };

  // 🧹 Reset when modal closes
  const handleOpenChange = (open: boolean) => {
    if (!open) {
      setTimeout(() => {
        setIsLoading(false);
        setError(null);
        setIsSuccess(false);
      }, 300);
    }
    onOpenChange(open);
  };

  const dummyQRUrl = `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=upi://pay?pa=dummy@upi&pn=Artify&am=${amount.toFixed(
    2
  )}`;

  return (
    <Dialog open={isOpen} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-center text-xl font-bold">
            Complete Your Payment
          </DialogTitle>
        </DialogHeader>

        <div className="flex flex-col items-center gap-4 py-2">
          {isSuccess ? (
            <div className="flex flex-col items-center gap-3 py-6">
              <CheckCircle2 className="h-12 w-12 text-green-500" />
              <h3 className="text-lg font-semibold">Payment Successful</h3>
              <p className="text-sm text-muted-foreground text-center">
                Your payment of ₹{amount.toFixed(2)} was received successfully.
              </p>
            </div>
          ) : (
            <>
              <p className="text-sm text-muted-foreground text-center">
                You are paying <strong>₹{amount.toFixed(2)}</strong> to <b>Artify</b>
              </p>

              <img
                src={dummyQRUrl}
                alt="Dummy UPI QR Code"
                className="rounded-lg border p-2 shadow-sm"
                width={200}
                height={200}
              />
              <p className="font-semibold text-sm">Scan to Pay via UPI</p>

              {error && (
                <div className="p-3 text-sm text-center rounded-md bg-destructive/10 text-destructive border border-destructive/20 w-full">
                  <p className="font-bold">Payment Failed</p>
                  <p>{error}</p>
                </div>
              )}

              <p className="text-xs text-muted-foreground text-center mt-2">
                Or choose a dummy payment method
              </p>

              <div className="w-full space-y-2">
                <Button
                  variant="outline"
                  className="w-full justify-start"
                  onClick={handleSubmit}
                  disabled={isLoading}
                >
                  {isLoading ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Wallet className="mr-2 h-4 w-4" />
                  )}
                  {isLoading ? "Processing..." : "Google Pay"}
                </Button>

                <Button
                  variant="outline"
                  className="w-full justify-start"
                  onClick={handleSubmit}
                  disabled={isLoading}
                >
                  {isLoading ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Landmark className="mr-2 h-4 w-4" />
                  )}
                  {isLoading ? "Processing..." : "Bank Transfer"}
                </Button>

                <Button
                  variant="outline"
                  className="w-full justify-start"
                  onClick={handleSubmit}
                  disabled={isLoading}
                >
                  {isLoading ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <CreditCard className="mr-2 h-4 w-4" />
                  )}
                  {isLoading ? "Processing..." : "Credit / Debit Card"}
                </Button>
              </div>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default DummyPaymentGateway;
