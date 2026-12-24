import { useState } from "react";
import { NavLink } from "react-router-dom";
import { LogOut } from "lucide-react";
import { NavigationIcon } from "../ui/AnimatedIcons";
import type { AuthUser } from "../../features/auth/auth";
import { ListDialog } from "../../features/lists/ListDialog";

// Only these consultation pages can be mounted on a phone, including via direct links.
const sections = [
  { to: "/app/contrats", label: "Contrats", icon: "description" },
  { to: "/app/dossiers", label: "Dossiers", icon: "folder" },
  { to: "/app/listes", label: "Lots", icon: "inventory_2" },
  { to: "/app/statistiques", label: "Statistiques", icon: "analytics" }
] as const;

export function isMobileSection(pathname: string) {
  const path = pathname.replace(/\/+$/, "").toLowerCase();
  return sections.some(section => section.to === path);
}

export function MobileNavigation({ user, isOnline, onLogout }: {
  user: AuthUser; isOnline: boolean; onLogout: () => void;
}) {
  const [account, setAccount] = useState(false);
  return <>
    <nav className="mobile-navigation" aria-label="Navigation principale">
      {sections.map(({ to, label, icon }) => (
        <NavLink key={to} to={to} end aria-label={label}>
          <NavigationIcon name={icon} size={21} />{label === "Statistiques" ? "Stats" : label}
        </NavLink>
      ))}
      <button type="button" onClick={() => setAccount(true)} aria-haspopup="dialog" aria-expanded={account}>
        <NavigationIcon name="account" size={21} />Compte
      </button>
    </nav>
    {account && <ListDialog title={user.name} onClose={() => setAccount(false)}>
      <div className="lists-dialog-body">
        {!isOnline && <span>Hors ligne</span>}
        <button type="button" className="btn btn-outline" onClick={onLogout}>
          <LogOut size={17} aria-hidden="true" />Se déconnecter
        </button>
      </div>
    </ListDialog>}
  </>;
}
