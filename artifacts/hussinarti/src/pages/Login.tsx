import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { GraduationCap, Loader2, Eye, EyeOff, LogIn } from "lucide-react";
import { useState, useEffect } from "react";
import { Link, useLocation } from "wouter";
import { useAuth } from "@/_core/hooks/useAuth";
import { signInWithGoogle, authFetch } from "@/lib/firebase";

export default function Login() {
  const { user, loading } = useAuth();
  const utils = trpc.useUtils();
  const [, setLocation] = useLocation();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [googleError, setGoogleError] = useState("");

  const redirectByRole = (role: string) => {
    if (role === "admin") setLocation("/dashboard/admin");
    else if (role === "teacher") setLocation("/dashboard/teacher");
    else if (role === "student") setLocation("/dashboard/student");
    else if (role === "parent") setLocation("/dashboard/parent");
    else setLocation("/role-selection");
  };

  const loginMutation = trpc.auth.login.useMutation({
    onSuccess: (user) => {
      utils.auth.me.setData(undefined, user);
      void utils.auth.me.invalidate();
      redirectByRole(user.role);
    },
  });

  // Redirect if already logged in
  useEffect(() => {
    if (loading || !user) return;
    redirectByRole(user.role);
  }, [user, loading, setLocation]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!identifier || !password) return;
    setGoogleError("");
    loginMutation.mutate({ identifier, password });
  };

  const handleGoogleLogin = async () => {
    setGoogleError("");
    setGoogleLoading(true);
    try {
      await signInWithGoogle();
      const base = (import.meta.env.BASE_URL as string).replace(/\/$/, "");
      const res = await authFetch(`${base}/api/auth/firebase`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setGoogleError(data.error || "تعذّر تسجيل الدخول بحساب Google");
        return;
      }
      if (data.user) {
        utils.auth.me.setData(undefined, data.user);
        void utils.auth.me.invalidate();
        redirectByRole(data.user.role);
      }
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code ?? "";
      if (code === "auth/popup-closed-by-user") {
        setGoogleError("تم إغلاق نافذة تسجيل الدخول قبل الإكمال");
      } else if (code === "auth/popup-blocked") {
        setGoogleError("المتصفح منع نافذة Google المنبثقة، اسمح بالنوافذ المنبثقة وحاول مرة أخرى");
      } else if (code === "auth/unauthorized-domain") {
        setGoogleError("هذا النطاق غير مضاف في قائمة النطاقات المصرح بها في Firebase Authentication");
      } else {
        setGoogleError(err instanceof Error ? err.message : "تعذّر تسجيل الدخول بحساب Google");
      }
    } finally {
      setGoogleLoading(false);
    }
  };

  if (loading) return (
    <div className="min-h-screen flex items-center justify-center">
      <Loader2 className="w-8 h-8 animate-spin text-primary" />
    </div>
  );

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 via-white to-indigo-50 flex items-center justify-center p-4" dir="rtl">
      <div className="w-full max-w-md">
        {/* Logo */}
        <div className="text-center mb-8">
          <div className="w-16 h-16 bg-primary rounded-2xl flex items-center justify-center mx-auto mb-4 shadow-lg">
            <GraduationCap className="w-8 h-8 text-white" />
          </div>
          <h1 className="text-2xl font-bold text-gray-800">مدارس حسينارتي</h1>
          <p className="text-gray-500 mt-1">تسجيل الدخول إلى حسابك</p>
        </div>

        <Card className="p-8 shadow-lg border-0">
          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1.5">المعرّف (ID) أو البريد الإلكتروني</label>
              <Input
                type="text"
                placeholder="مثال: 1 أو STU-000001 أو name@email.com"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                autoComplete="username"
                required
                className="text-right"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1.5">كلمة المرور</label>
              <div className="relative">
                <Input
                  type={showPassword ? "text" : "password"}
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  required
                  className="text-right pl-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((p) => !p)}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {(loginMutation.error || googleError) && (
              <p className="text-red-500 text-sm bg-red-50 p-3 rounded-lg">
                {googleError || loginMutation.error?.message}
              </p>
            )}

            <Button
              type="submit"
              className="w-full h-11 text-base font-semibold"
              disabled={loginMutation.isPending || googleLoading || !identifier || !password}
            >
              {loginMutation.isPending ? (
                <><Loader2 className="w-4 h-4 animate-spin ml-2" /> جاري الدخول...</>
              ) : "تسجيل الدخول"}
            </Button>
          </form>

          <div className="relative my-5">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-gray-200" />
            </div>
            <div className="relative flex justify-center text-xs">
              <span className="bg-white px-3 text-gray-400">أو</span>
            </div>
          </div>

          <Button
            type="button"
            variant="outline"
            className="w-full h-11 text-sm font-semibold"
            disabled={googleLoading || loginMutation.isPending}
            onClick={handleGoogleLogin}
          >
            {googleLoading ? (
              <><Loader2 className="w-4 h-4 animate-spin ml-2" /> جاري الاتصال بحساب Google...</>
            ) : (
              <><LogIn className="w-4 h-4 ml-2" /> تسجيل الدخول بحساب Google</>
            )}
          </Button>

          <div className="mt-6 text-center text-sm text-gray-500">
            ليس لديك حساب؟{" "}
            <Link href="/register" className="text-primary font-medium hover:underline">
              إنشاء حساب جديد
            </Link>
          </div>
        </Card>
      </div>
    </div>
  );
}
