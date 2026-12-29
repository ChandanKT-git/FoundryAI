import { useNavigate } from "react-router-dom";
import { LogOut } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/components/auth/AuthProvider";

const initials = (name = "", email = "") => {
  const parts = (name || email).trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return (parts[0] || "?").slice(0, 2).toUpperCase();
};

export function UserMenu() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const signOut = async (e) => {
    e.preventDefault();
    const pending = logout();
    navigate("/", { replace: true });
    await pending;
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-testid="user-menu-trigger"
          aria-label="User menu"
          className="grid h-9 w-9 place-items-center rounded-full border border-[#1F2937] bg-[#111827] font-mono text-xs font-semibold text-slate-200 transition-[border-color,box-shadow] hover:border-[#00F0FF]/60 hover:text-white hover:shadow-[0_0_16px_rgba(0,240,255,0.25)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]/60"
        >
          {initials(user?.name, user?.email)}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56 border-[#1F2937] bg-[#111827] text-slate-200">
        <DropdownMenuLabel className="pb-1">
          <p className="truncate text-sm font-semibold text-white">{user?.name || "Account"}</p>
          <p className="truncate text-xs font-normal text-slate-400">{user?.email}</p>
        </DropdownMenuLabel>
        <DropdownMenuSeparator className="bg-[#1F2937]" />
        <DropdownMenuItem
          data-testid="sign-out-button"
          onSelect={signOut}
          className="cursor-pointer text-slate-300 focus:bg-[#1F293D] focus:text-white"
        >
          <LogOut className="h-4 w-4" /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export default UserMenu;
