import Login from "@/components/login-form";
export default function LoginPage() {
  return (
    <Login
      demoEnabled={
        process.env.NODE_ENV !== "production" &&
        process.env.DEMO_LOGIN_ENABLED === "true"
      }
    />
  );
}
