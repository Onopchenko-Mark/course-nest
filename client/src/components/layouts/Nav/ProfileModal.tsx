"use client";
import Button from "@/components/Buttons/Button";
import IconButton from "@/components/Buttons/IconButton";
import { Dispatch, SetStateAction, useState, useEffect } from "react";
import api from "@/utils/axiosInstance";
import { AxiosError } from "axios";
import toast from "react-hot-toast";
import handleAxiosError from "@/utils/handleAxiosError";
import Image from "next/image";
import Input from "@/components/Inputs/Input";
import Modal from "../Modal";

interface UserProfileData {
  username: string;
  email: string;
  about: string;
  profilePicture?: string | null;
  hasPassword: boolean;
  hasGoogle?: boolean;
}

type ProfileModalProps = {
  setIsProfileOpen: Dispatch<SetStateAction<boolean>>;
  handleLogout: () => void;
  refreshUserProfile: () => Promise<void>;
};

const ProfileModal = ({
  setIsProfileOpen,
  handleLogout,
  refreshUserProfile, // The refresh function
}: ProfileModalProps) => {
  const handleSaveProfile = async (formData: FormData) => {
    try {
      await api.patch("/users/me", formData, {
        headers: {
          "Content-Type": "multipart/form-data",
        },
      });
      toast.success("Profile updated successfully!");
      setIsProfileOpen(false);
      await refreshUserProfile(); // Reload the signed-in user everywhere it is shown
    } catch (error) {
      handleAxiosError(error);
    }
  };

  // Define state variables
  const [nameInputValue, setNameInputValue] = useState("");
  const [emailInputValue, setEmailInputValue] = useState("");
  const [aboutTextAreaValue, setAboutTextAreaValue] = useState("");
  const [passwordInputValue, setPasswordInputValue] = useState("");
  const [currentPasswordValue, setCurrentPasswordValue] = useState("");
  const [profilePictureFile, setProfilePictureFile] = useState<File | null>(
    null
  );
  const [profilePicturePreview, setProfilePicturePreview] = useState<
    string | null
  >(null);
  const [currentNameInputValue, setCurrentNameInputValue] = useState("");
  const [currentEmailInputValue, setCurrentEmailInputValue] = useState("");
  const [currentAboutTextAreaValue, setCurrentAboutTextAreaValue] =
    useState("");
  const [currentUserProfile, setCurrentUserProfile] =
    useState<UserProfileData | null>(null);

  // Fetch the user profile
  useEffect(() => {
    const fetchUserProfile = async () => {
      try {
        const response = await api.get("/session");
        if (response.data && response.data.user) {
          const userData = response.data.user;
          setCurrentUserProfile(userData);
          setCurrentNameInputValue(userData.username || "Your Name");
          setCurrentEmailInputValue(userData.email || "youremail@example.com");
          setCurrentAboutTextAreaValue(userData.about || "I am...");

          // Set the profile picture preview if present
          if (userData.profilePicture) {
            setProfilePicturePreview(userData.profilePicture);
          } else {
            setProfilePicturePreview(null);
          }
        } else {
          await refreshUserProfile(); // The session ended: AuthProvider signs out and goes to log in
        }
      } catch (error) {
        if (error instanceof AxiosError) {
          handleAxiosError(error);
        } else {
          toast.error("Failed to load profile information.");
        }
      }
    };

    fetchUserProfile();
  }, [refreshUserProfile]);

  const handleProfilePictureChange = (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    // Free the object URL of an earlier choice before replacing it.
    if (profilePicturePreview?.startsWith("blob:")) URL.revokeObjectURL(profilePicturePreview);
    setProfilePictureFile(file ?? null);
    // No file: back to the saved picture, which /session sends as a data URL.
    setProfilePicturePreview(file ? URL.createObjectURL(file) : currentUserProfile?.profilePicture ?? null);
  };

  // Google-only accounts set a first password without a current one.
  const hasPassword = currentUserProfile?.hasPassword !== false;
  // A Google-linked account keeps its Google email; the server refuses a change.
  const hasGoogle = currentUserProfile?.hasGoogle === true;

  const onSubmit = (event: React.FormEvent) => {
    event.preventDefault();

    const formData = new FormData();
    formData.append("name", nameInputValue);
    formData.append("email", emailInputValue);
    formData.append("about", aboutTextAreaValue);
    formData.append("password", passwordInputValue);
    if (hasPassword) formData.append("currentPassword", currentPasswordValue);

    if (profilePictureFile) {
      formData.append("profilePicture", profilePictureFile);
    }

    handleSaveProfile(formData);
  };

  return (
    <Modal
      title="My Profile"
      closeModal={() => setIsProfileOpen(false)}
      footer={<Button text="Save Changes" onClick={onSubmit} />}
    >
      {/* TOP ICONS */}
      <div className="absolute top-0 p-4 inset-x-0 flex justify-between items-center">
        <IconButton onClick={handleLogout} icon={"exit"} />
        <IconButton onClick={() => setIsProfileOpen(false)} icon={"close"} />
      </div>
      <div className="self-stretch h-fit flex-col justify-start items-center gap-4 flex">
        <div className="flex-col justify-start items-start gap-2 flex">
          <div className="w-40 h-40 sm:w-[200px] sm:h-[200px] max-w-full rounded-full overflow-hidden">
            {profilePicturePreview ? (
              <Image
                src={profilePicturePreview} // base64 image source
                alt="Profile Preview"
                className="w-full h-full object-cover"
                width={128}
                height={128}
              />
            ) : (
              <div className="w-full h-full bg-[#d9d9d9]" />
            )}
          </div>
          <label
            htmlFor="profilePictureInput"
            className="w-full text-center label text-lms-purple-600 underline cursor-pointer"
          >
            Edit Profile Photo
          </label>
          <input
            type="file"
            id="profilePictureInput"
            name="profilePicture"
            accept="image/*"
            className="hidden"
            onChange={handleProfilePictureChange}
          />
        </div>
        <form onSubmit={onSubmit} className="w-full h-fit flex flex-col gap-4">
          <Input
            type="text"
            name="name"
            placeholder={currentNameInputValue}
            label={"Name"}
            value={nameInputValue}
            onChange={(e) => setNameInputValue(e.target.value)}
          />
          <Input
            type="text"
            name="email"
            placeholder={currentEmailInputValue}
            label={"Email"}
            value={emailInputValue}
            onChange={(e) => setEmailInputValue(e.target.value)}
            disabled={hasGoogle}
            description={
              hasGoogle
                ? "Signed in with Google: your email comes from your Google account."
                : undefined
            }
          />

          <Input
            type="textarea"
            label={"About You"}
            name={"about"}
            placeholder={currentAboutTextAreaValue}
            rows={3}
            value={aboutTextAreaValue}
            onChange={(e) => setAboutTextAreaValue(e.target.value)}
          />
        </form>
        <div className="w-full h-fit flex flex-col sm:flex-row justify-center items-stretch sm:items-center gap-4">
          <Input
            label={hasPassword ? "New password" : "Set a password"}
            name={"password"}
            placeholder="**************"
            type="password"
            value={passwordInputValue}
            onChange={(e) => setPasswordInputValue(e.target.value)}
          />
          {/* The server requires the current password to change the email or an existing password. */}
          {hasPassword && (
            <Input
              label={"Current password"}
              name={"currentPassword"}
              placeholder="**************"
              type="password"
              value={currentPasswordValue}
              onChange={(e) => setCurrentPasswordValue(e.target.value)}
            />
          )}
        </div>
      </div>
    </Modal>
  );
};

export default ProfileModal;
