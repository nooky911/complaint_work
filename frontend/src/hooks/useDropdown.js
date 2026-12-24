import { useState, useRef, useEffect } from "react";

export const useDropdown = (initialState = false, onCloseCallback, menuRef) => {
  const [isOpen, setIsOpen] = useState(initialState);
  const containerRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target) &&
        !menuRef?.current?.contains(e.target)
      ) {
        setIsOpen(false);
        if (onCloseCallback) onCloseCallback();
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isOpen, onCloseCallback, menuRef]);

  const toggleDropdown = () => setIsOpen(!isOpen);
  const closeDropdown = () => {
    setIsOpen(false);
    if (onCloseCallback) onCloseCallback();
  };

  return {
    isOpen,
    setIsOpen,
    containerRef,
    toggleDropdown,
    closeDropdown,
  };
};
