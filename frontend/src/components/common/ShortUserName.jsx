import { useAuth } from "../../context/AuthContext";
import { profilePhotoEndpoint, useProfileThumbnail } from "../../hooks/api/useProfilePhoto";
import { formatFullName } from "../../utils/formatters";
import UserAvatar from "./UserAvatar";

export default function ShortUserName({
  name,
  userId,
  photoUrl,
  fallback = "—",
  className = "",
  avatarClassName = "size-4 text-indigo-600",
  iconSize = 14,
  children,
}) {
  const { user } = useAuth();
  const isSelf = user?.id != null && user.id === userId;
  const thumbnail = useProfileThumbnail(
    user?.id,
    userId,
    isSelf ? `/api/v1${profilePhotoEndpoint}` : photoUrl,
  );
  const fullName = name?.trim();
  return (
    <span
      className={`inline-flex max-w-full min-w-0 items-center gap-1.5 ${className}`}
    >
      <span
        className={`relative grid shrink-0 place-items-center rounded-full ${avatarClassName}`}
      >
        <UserAvatar
          photo={thumbnail.isError ? null : thumbnail.data}
          iconSize={iconSize}
        />
      </span>
      <span className="min-w-0 wrap-anywhere" title={fullName}>
        {fullName ? formatFullName(fullName) : fallback}
      </span>
      {children}
    </span>
  );
}
