import { useEffect, useRef } from "react";
import { User } from "lucide-react";

export default function UserAvatar({ photo, photoUrl, iconSize }) {
  const imageRef = useRef(null);

  useEffect(() => {
    if (!photo) return;
    const image = imageRef.current;
    const source = URL.createObjectURL(photo);
    image.style.visibility = "";
    image.src = source;
    return () => URL.revokeObjectURL(source);
  }, [photo]);

  return (
    <>
      <User size={iconSize} aria-hidden="true" />
      {(photo || photoUrl) && (
        <img
          ref={imageRef}
          src={photo ? undefined : photoUrl}
          alt=""
          className="absolute inset-0 h-full w-full rounded-full object-cover"
          onError={(event) => {
            event.currentTarget.style.visibility = "hidden";
          }}
        />
      )}
    </>
  );
}
