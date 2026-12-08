"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import LoadingSpinner from "@/components/layouts/LoadingSpinner";
import { useAuth } from "@/context/AuthContext";
import Button from "@/components/Buttons/Button";
import Link from "next/link";
import Input from "@/components/Inputs/Input";
import GoogleButton from "@/components/Buttons/GoogleButton";
import useGoogleLogin from "@/hooks/useGoogleLogin";
import { hasIntent } from "@/utils/signInIntent";

export default function SignupForm() {
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const router = useRouter();
  const { loading, signup, user } = useAuth();
  const google = useGoogleLogin();

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    if (await signup(username, email, password))
      toast.success("Account created successfully!");
  };

  // Redirect once: the user is set again when it is completed after sign-in, by which time
  // AuthProvider has already taken the pending intent. Signed in, the page stays a spinner until
  // the navigation lands.
  const redirected = useRef(false);
  useEffect(() => {
    if (user && !loading && !redirected.current) {
      redirected.current = true;
      // AuthProvider carries on with a pending intent instead.
      if (!hasIntent()) router.replace("/dashboard");
    }
  }, [user, loading, router]);

  // Wait for the Google check too, so the button does not pop in and shift the form.
  if (loading || user || google === undefined) return <LoadingSpinner text="Loading..." />;

  return (
    <div className="w-full min-h-page grid place-content-center bg-lms-white gap-2">
      <Link
        href="/"
        className="text-sm text-lms-black-300 font-medium underline underline-offset-1"
      >
        {"< Home"}
      </Link>
      <form
        onSubmit={handleSubmit}
        className="flex flex-col items-center justify-center h-full gap-12 w-[80vw] sm:w-80"
      >
        <h1 className="w-full text-left text-lg sm:text-xl">Create account</h1>
        <div className="flex flex-col gap-6 w-full">
          <Input
            type="text"
            name="username"
            label="Username"
            placeholder="Your Username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            required
          />
          <Input
            type="text"
            name="email"
            label="Email"
            placeholder="Your Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <Input
            type="password"
            name="password"
            label="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </div>

        <div className="flex flex-col gap-4 w-full">
          <Button
            type="submit"
            className="w-full label-bold"
            text={"Sign Up"}
            appearance={"normal"}
          />
          {google && <GoogleButton />}
        </div>
      </form>
      <p className="text-sm text-lms-black-300">
        Already have an account?{" "}
        <Link href="/login" className="underline underline-offset-1">
          Log in
        </Link>
      </p>
      <Link
        href="/privacy"
        className="justify-self-center w-fit text-sm text-lms-black-300 underline underline-offset-1"
      >
        Privacy policy
      </Link>
    </div>
  );
}
