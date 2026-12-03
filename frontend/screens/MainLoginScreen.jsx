import React from 'react';
import { Landing3D } from '../components/Landing/Landing3D.jsx';
import './LoginScreen.css';

// The landing page. Choosing a role (or "Log in") calls onLogin(roleId); MainApp then shows the auth screen.
export const LoginScreen = ({ onLogin }) => {
  return <Landing3D onGetStarted={onLogin} />;
};

export const MainLoginScreen = LoginScreen;
