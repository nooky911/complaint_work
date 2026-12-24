import { shakeInvalidFields } from "../utils/fieldValidationFeedback";
import { PROFILE_FIELDS_LABELS } from "../constants/labels";
import { Form, Input, Button, Card, message } from "antd";
import { UserOutlined, LockOutlined } from "@ant-design/icons";
import { useNavigate } from "react-router-dom";
import { useRef, useState } from "react";

import { useAuth } from "../context/AuthContext";
import api from "../api/api";
import backgroundImage from "../assets/images/background.jpg";

const LAST_LOGIN_KEY = "last-successful-login";

const LoginPage = () => {
  const { login } = useAuth();
  const navigate = useNavigate();
  const loginForm = useRef(null);
  const [loading, setLoading] = useState(false);
  const [lastLogin] = useState(() => {
    try {
      return localStorage.getItem(LAST_LOGIN_KEY) ?? "";
    } catch {
      return "";
    }
  });

  const onFinish = async (values) => {
    setLoading(true);
    try {
      const formData = new FormData();
      formData.append("login", values.login);
      formData.append("password", values.password);

      await api.post("/auth/login", formData);

      await login();
      try {
        localStorage.setItem(LAST_LOGIN_KEY, values.login);
      } catch {
        // Вход доступен и без локального хранилища.
      }
      message.success("Успешный вход!");
      navigate("/profile", { replace: true });
    } catch (error) {
      message.error(
        "Ошибка входа: " + (error.response?.data?.detail || "Ошибка"),
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="flex min-h-screen items-center justify-center bg-cover bg-center bg-no-repeat"
      style={{
        backgroundImage: `linear-gradient(rgba(0, 0, 0, 0.5), rgba(0, 0, 0, 0.5)), url(${backgroundImage})`,
      }}
    >
      <div className="w-full max-w-100 px-4">
        <Card
          title={<span className="text-lg font-bold">Вход в систему</span>}
          className="border-none bg-white/90 shadow-2xl backdrop-blur-md"
        >
          <div ref={loginForm}>
          <Form
            name="login"
            initialValues={{ login: lastLogin }}
            onFinish={onFinish}
            onFinishFailed={() => shakeInvalidFields(loginForm.current)}
            layout="vertical"
            size="large"
          >
            <Form.Item
              name="login"
              rules={[{ required: true, message: "Введите логин!" }]}
            >
              <Input
                prefix={<UserOutlined />}
                placeholder={PROFILE_FIELDS_LABELS.login}
                autoComplete="username"
              />
            </Form.Item>

            <Form.Item
              name="password"
              rules={[{ required: true, message: "Введите пароль!" }]}
            >
              <Input.Password
                prefix={<LockOutlined />}
                placeholder="Пароль"
                autoComplete="current-password"
              />
            </Form.Item>

            <Form.Item className="mb-0">
              <Button
                type="primary"
                htmlType="submit"
                block
                loading={loading}
                className="h-12 bg-blue-600 font-bold transition-colors hover:bg-blue-700"
              >
                Войти
              </Button>
            </Form.Item>
          </Form>
          </div>
        </Card>
      </div>
    </div>
  );
};

export default LoginPage;
