import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import "@/App.css";
import { AuthProvider, useAuth } from "@/components/auth/AuthProvider";
import { Toaster } from "@/components/ui/sonner";
import Landing from "@/pages/Landing";
import Dashboard from "@/pages/Dashboard";
import Workspace from "@/pages/Workspace";
import AuthShell from "@/pages/AuthShell";
import SignIn from "@/pages/SignIn";
import SignUp from "@/pages/SignUp";

const Protected = ({ children }) => {
  const { user, loading } = useAuth();
  if (loading) {
    return <div className="grid min-h-screen place-items-center bg-[#0B0F17] font-mono text-xs text-slate-500">Checking session…</div>;
  }
  return user ? children : <Navigate to="/sign-in" replace />;
};

const Home = () => {
  const { user, loading } = useAuth();
  if (!loading && user) return <Navigate to="/dashboard" replace />;
  return <Landing />;
};

function App() {
  return (
    <div className="App">
      <BrowserRouter useTransitions={false}>
        <AuthProvider>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/sign-in/*" element={<AuthShell><SignIn /></AuthShell>} />
            <Route path="/sign-up/*" element={<AuthShell><SignUp /></AuthShell>} />
            <Route path="/dashboard" element={<Protected><Dashboard /></Protected>} />
            <Route path="/p/:id" element={<Protected><Workspace /></Protected>} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </AuthProvider>
      </BrowserRouter>
      <Toaster theme="dark" position="bottom-right" />
    </div>
  );
}

export default App;
