import { CASE_VIEW_LABELS, NAVIGATION_LABELS, SHARED_LABELS } from "../../constants/labels";
import { useLayoutEffect, useRef } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { canManageEquipment, getHomeSection } from "../../utils/userSections";

export function SectionNavigation() {
  const { user } = useAuth();
  const location = useLocation();
  const trackRef = useRef(null);
  const indicatorRef = useRef(null);

  useLayoutEffect(() => {
    const track = trackRef.current;
    const indicator = indicatorRef.current;

    const updateIndicator = () => {
      const activeLink = track.querySelector('[aria-current="page"]');
      indicator.style.opacity = activeLink ? "1" : "0";
      if (activeLink) {
        indicator.style.width = `${activeLink.offsetWidth}px`;
        indicator.style.transform = `translateX(${activeLink.offsetLeft}px)`;
      }
    };

    updateIndicator();
    const observer = new ResizeObserver(updateIndicator);
    track.querySelectorAll("li").forEach((item) => observer.observe(item));
    return () => observer.disconnect();
  }, [location.pathname, user]);

  const homeSection = getHomeSection(user, location);
  const direction = homeSection === "/train" ? "train" : "loco";
  const prefix = direction === "train" ? "/train" : "";
  const sections = [
    { title: "Список случаев", to: homeSection },
  ];

  if (!user.restricted_access) {
    sections.push(
      { title: NAVIGATION_LABELS.passports, to: `${prefix}/product-passports` },
      { title: NAVIGATION_LABELS.stock, to: "/omega-stock" },
    );
    if (canManageEquipment(user, direction)) {
      sections.push({ title: SHARED_LABELS.equipment, to: `${prefix}/equipment-management` });
    }
    sections.push({ title: CASE_VIEW_LABELS.notes, to: "/tasks" });
  }

  return (
    <nav aria-label="Разделы приложения" className="order-3 w-full min-w-0 overflow-x-auto lg:order-2 lg:w-auto lg:flex-1">
      <div ref={trackRef} className="relative isolate mx-auto w-max">
        <span
          ref={indicatorRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0.5 left-0 rounded-full bg-[#2858ad] opacity-0 motion-safe:transition-[transform,width,opacity] motion-safe:duration-200 motion-safe:ease-out"
        />
        <ul className="flex items-center gap-1 px-2 py-0.5">
          {sections.map(({ title, to }) => (
            <li key={to} className="z-10">
              <NavLink
                to={to}
                end
                state={{
                  returnTo: homeSection,
                  profileFilters: ["/dashboard", "/train"].includes(to)
                    ? location.state?.profileFilters
                    : undefined,
                }}
                className={({ isActive }) =>
                  `block rounded-full px-3 py-0.5 text-sm leading-5 font-semibold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-200 sm:px-5 ${
                    isActive ? "text-white" : "text-slate-200 hover:bg-white/10 hover:text-white"
                  }`
                }
              >
                {title}
              </NavLink>
            </li>
          ))}
        </ul>
      </div>
    </nav>
  );
}
