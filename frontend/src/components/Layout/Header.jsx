import { AnimatedCollapse } from "../common/AnimatedCollapse";
import { NAVIGATION_LABELS } from "../../constants/labels";
import trainIcon from "../../assets/icons/train.png";
import electricTrainIcon from "../../assets/icons/electric-train.png";
import { useDropdown } from "../../hooks/useDropdown";
import { ChevronDown, LogOut, Shield, UserRound } from "lucide-react";
import NotificationsMenu from "./NotificationsMenu";
import { SectionNavigation } from "./SectionNavigation";
import ShortUserName from "../common/ShortUserName";
import { useAuth } from "../../context/AuthContext";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { getHomeSection } from "../../utils/userSections";
import ulLogo from "../../assets/logo/ul-logo.svg";

export default function Header() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { isOpen, setIsOpen, containerRef: dropdownRef } = useDropdown();


  if (!user) return null;

  const homeSection = getHomeSection(user, location);
  const isTrainSection = homeSection === "/train";

  return (
    <header className="sticky top-0 z-40 shrink-0 rounded-b-lg bg-[#00204c] text-white shadow-sm">
      <div className="flex w-full flex-wrap items-center justify-between gap-x-3 py-[0.2625rem] pr-3 pl-4 sm:pr-5 sm:pl-8 lg:flex-nowrap lg:gap-x-5">
        <Link
          to={homeSection}
          className="order-1 flex min-w-0 shrink-0 items-center gap-2 text-[14.25px] leading-none font-normal whitespace-nowrap text-white focus-visible:outline-2 focus-visible:outline-blue-200 sm:text-[19.8px]"
        >
          <img
            src={ulLogo}
            alt="Уральские локомотивы"
            width={180}
            height={32}
            fetchPriority="high"
            className="h-6 w-auto sm:h-8"
          />
          <span className="ml-1 h-5 w-px bg-white/25" aria-hidden="true" />
          <span className="header-brand-title">Справка ПРР</span>
        </Link>

        <SectionNavigation />

        <div
          className="relative order-2 flex shrink-0 items-center gap-1 lg:order-3 lg:border-l lg:border-white/25 lg:pl-3"
          ref={dropdownRef}
        >
          <NotificationsMenu userId={user.id} showDirection={user.role === "superadmin" || user.direction === "both"} />
          <button
            aria-expanded={isOpen}
            onClick={() => setIsOpen(!isOpen)}
            className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-white transition-colors hover:bg-white/10"
          >
            <ShortUserName
              name={user.full_name}
              userId={user.id}
              fallback="Пользователь"
              className="gap-2 text-sm font-medium text-white [&>span:last-child]:hidden sm:[&>span:last-child]:inline"
              avatarClassName="size-8 bg-blue-100 text-blue-600"
              iconSize={18}
            />
            <ChevronDown
              size={16}
              className={`text-slate-300 transition-transform ${isOpen ? "rotate-180" : ""}`}
            />
          </button>

          <AnimatedCollapse open={isOpen} className="absolute top-full right-0 z-50 mt-2 w-48">
            <div className="rounded-md border border-gray-100 bg-white py-1 shadow-lg">
              <Link
                to="/profile"
                state={{ returnTo: homeSection }}
                onClick={() => setIsOpen(false)}
                className="flex w-full items-center gap-2 px-4 py-2 text-sm text-gray-700 hover:bg-gray-100"
              >
                <UserRound size={16} aria-hidden="true" />
                {NAVIGATION_LABELS.profile}
              </Link>
              {user.role === "superadmin" && !user.restricted_access && (
                <Link
                  to="/admin/users"
                  onClick={() => setIsOpen(false)}
                  className="flex w-full items-center gap-2 px-4 py-2 text-sm text-gray-700 hover:bg-gray-100"
                >
                  <Shield size={16} aria-hidden="true" />
                  Админ-панель
                </Link>
              )}
              {!user.restricted_access && (
                <button
                  onClick={() => {
                    navigate(isTrainSection ? "/dashboard" : "/train");
                    setIsOpen(false);
                  }}
                  className="flex w-full items-center gap-2 px-4 py-2 text-sm text-gray-700 hover:bg-gray-100"
                >
                  <img
                    src={String(isTrainSection ? electricTrainIcon : trainIcon)}
                    alt=""
                    className="h-4 w-4 shrink-0 object-contain"
                  />
                  {isTrainSection ? "Локомотивы" : "Электропоезда"}
                </button>
              )}
              <div className="my-1 border-t border-gray-50" />

              <button
                onClick={logout}
                className="flex w-full items-center gap-2 px-4 py-2 text-sm text-red-600 hover:bg-red-50"
              >
                <LogOut size={14} /> Выйти
              </button>
            </div>
          </AnimatedCollapse>
        </div>
      </div>
    </header>
  );
}
