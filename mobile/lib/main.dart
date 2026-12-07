import 'dart:async';

import 'package:flutter/material.dart';
import 'package:firebase_core/firebase_core.dart';

import 'api_service.dart';
import 'firebase_options.dart';
import 'push_notification_service.dart';
import 'dashboard_screen.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await Firebase.initializeApp(options: DefaultFirebaseOptions.currentPlatform);
  runApp(const MediHomeApp());
  // Do not hold the first screen behind notification setup.
  unawaited(
    PushNotificationService.initialize().catchError((error) {
      debugPrint('Notification setup deferred: $error');
    }),
  );
}

class MH {
  static const teal = Color(0xFF08A6A6);
  static const green = Color(0xFF287D6B);
  static const deepGreen = Color(0xFF063D32);
  static const leaf = Color(0xFF0B563F);
  static const pale = Color(0xFFF2FBF9);
  static const ink = Color(0xFF25483F);
  static const muted = Color(0xFF82958E);
  static const line = Color(0xFFE6EFEB);
}

class MediHomeApp extends StatelessWidget {
  const MediHomeApp({super.key});
  @override
  Widget build(BuildContext context) => MaterialApp(
    title: 'MediHome',
    debugShowCheckedModeBanner: false,
    theme: ThemeData(
      useMaterial3: true,
      scaffoldBackgroundColor: MH.pale,
      colorScheme: ColorScheme.fromSeed(seedColor: MH.green, primary: MH.green),
      fontFamily: 'Manrope',
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: const Color(0xFFF2F4F2),
        contentPadding: const EdgeInsets.symmetric(
          horizontal: 15,
          vertical: 17,
        ),
        hintStyle: const TextStyle(color: Color(0xFF9AA7A1), fontSize: 12),
        prefixIconColor: const Color(0xFF81928B),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: BorderSide.none,
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: BorderSide.none,
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: const BorderSide(color: MH.green, width: 1.4),
        ),
      ),
    ),
    routes: {'/login': (_) => const AuthScreen(register: false)},
    home: const SplashScreen(),
  );
}

class SplashScreen extends StatefulWidget {
  const SplashScreen({super.key});
  @override
  State<SplashScreen> createState() => _SplashScreenState();
}

class _SplashScreenState extends State<SplashScreen>
    with TickerProviderStateMixin {
  late final AnimationController _logo = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1150),
  );
  late final AnimationController _pulse = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1800),
  )..repeat(reverse: true);
  late final Animation<double> _scale = CurvedAnimation(
    parent: _logo,
    curve: Curves.elasticOut,
  );
  late final Animation<double> _fade = CurvedAnimation(
    parent: _logo,
    curve: Curves.easeOut,
  );
  late final Animation<Offset> _taglineSlide =
      Tween<Offset>(begin: const Offset(0, .35), end: Offset.zero).animate(
        CurvedAnimation(
          parent: _logo,
          curve: const Interval(.35, 1, curve: Curves.easeOutCubic),
        ),
      );

  @override
  void initState() {
    super.initState();
    _logo.forward();
    _resolveStartup();
  }

  Future<void> _resolveStartup() async {
    await Future.delayed(const Duration(milliseconds: 850));
    final user = await ApiService.restoreSession();
    if (!mounted) return;
    if (user != null) {
      PushNotificationService.registerDevice();
      Navigator.of(context)
          .pushReplacement(_softRoute(DashboardScreen(user: user)));
    } else {
      Navigator.of(context)
          .pushReplacement(_softRoute(const AuthScreen(register: false)));
    }
  }

  @override
  void dispose() {
    _logo.dispose();
    _pulse.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: MH.teal,
    body: SizedBox.expand(
      child: Stack(
        alignment: Alignment.center,
        children: [
          Positioned(
            top: -110,
            right: -95,
            child: _glow(310, Colors.white.withValues(alpha: .055)),
          ),
          Positioned(
            bottom: -145,
            left: -105,
            child: _glow(340, const Color(0xFF006F70).withValues(alpha: .3)),
          ),
          Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              AnimatedBuilder(
                animation: _pulse,
                builder: (context, child) => Transform.scale(
                  scale: 1 + (_pulse.value * .055),
                  child: Container(
                    width: 150,
                    height: 150,
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      border: Border.all(
                        color: Colors.white.withValues(
                          alpha: .16 + _pulse.value * .12,
                        ),
                        width: 1.4,
                      ),
                      boxShadow: [
                        BoxShadow(
                          color: Colors.white.withValues(
                            alpha: .09 + _pulse.value * .08,
                          ),
                          blurRadius: 32 + _pulse.value * 16,
                          spreadRadius: 3,
                        ),
                      ],
                    ),
                    child: child,
                  ),
                ),
                child: FadeTransition(
                  opacity: _fade,
                  child: ScaleTransition(
                    scale: _scale,
                    child: Container(
                      margin: const EdgeInsets.all(17),
                      decoration: BoxDecoration(
                        color: Colors.white,
                        borderRadius: BorderRadius.circular(34),
                        boxShadow: [
                          BoxShadow(
                            color: Colors.black.withValues(alpha: .12),
                            blurRadius: 25,
                            offset: const Offset(0, 12),
                          ),
                        ],
                      ),
                      child: const Center(
                        child: _MedicalMark(size: 78, color: MH.teal),
                      ),
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 25),
              FadeTransition(
                opacity: _fade,
                child: SlideTransition(
                  position: _taglineSlide,
                  child: Column(
                    children: [
                      const Text(
                        'MediHome',
                        style: TextStyle(
                          color: Colors.white,
                          fontSize: 29,
                          fontWeight: FontWeight.w900,
                          letterSpacing: 1.1,
                        ),
                      ),
                      const SizedBox(height: 9),
                      Text(
                        'DEDICATED TO YOUR WELLNESS',
                        style: TextStyle(
                          color: Colors.white.withValues(alpha: .88),
                          fontSize: 10,
                          letterSpacing: 2.3,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),
          Positioned(
            bottom: 38,
            child: FadeTransition(
              opacity: _fade,
              child: Text(
                'CARE  •  CONNECT  •  HEAL',
                style: TextStyle(
                  color: Colors.white.withValues(alpha: .65),
                  fontSize: 9,
                  letterSpacing: 2,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
          ),
        ],
      ),
    ),
  );

  Widget _glow(double size, Color color) => Container(
    width: size,
    height: size,
    decoration: BoxDecoration(shape: BoxShape.circle, color: color),
  );
}

class _MedicalMark extends StatelessWidget {
  const _MedicalMark({this.size = 42, this.color = MH.green});
  final double size;
  final Color color;
  @override
  Widget build(BuildContext context) => Stack(
    alignment: Alignment.center,
    children: [
      Icon(Icons.health_and_safety_rounded, size: size, color: color),
      Icon(Icons.add_rounded, size: size * .42, color: Colors.white),
    ],
  );
}

Route<void> _softRoute(Widget page) => PageRouteBuilder<void>(
  pageBuilder: (_, animation, secondaryAnimation) => page,
  transitionDuration: const Duration(milliseconds: 850),
  transitionsBuilder: (_, animation, secondaryAnimation, child) {
    final curved = CurvedAnimation(
      parent: animation,
      curve: Curves.easeOutCubic,
    );
    return FadeTransition(
      opacity: curved,
      child: SlideTransition(
        position: Tween<Offset>(
          begin: const Offset(0, .045),
          end: Offset.zero,
        ).animate(curved),
        child: child,
      ),
    );
  },
);

class _LeafHeader extends StatelessWidget {
  const _LeafHeader({required this.register});
  final bool register;
  @override
  Widget build(BuildContext context) => ClipPath(
    clipper: _BotanicalWaveClipper(),
    child: Container(
      height: 222,
      width: double.infinity,
      decoration: const BoxDecoration(
        gradient: LinearGradient(
          colors: [Color(0xFF031E19), Color(0xFF07513C), Color(0xFF0C654B)],
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
        ),
      ),
      child: Stack(
        children: [
          Positioned(left: -25, top: -25, child: _leafCluster(170, -24)),
          Positioned(right: -24, top: 5, child: _leafCluster(155, 30)),
          Positioned(
            left: 100,
            top: 76,
            child: Transform.rotate(
              angle: -.25,
              child: Icon(
                Icons.spa_rounded,
                size: 100,
                color: Colors.white.withValues(alpha: .07),
              ),
            ),
          ),
          Positioned.fill(
            child: Center(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Container(
                    width: 68,
                    height: 68,
                    decoration: BoxDecoration(
                      color: Colors.white.withValues(alpha: .12),
                      borderRadius: BorderRadius.circular(23),
                      border: Border.all(
                        color: Colors.white.withValues(alpha: .25),
                      ),
                    ),
                    child: const Center(
                      child: _MedicalMark(size: 43, color: Colors.white),
                    ),
                  ),
                  const SizedBox(height: 9),
                  Text(
                    'MediHome',
                    style: TextStyle(
                      color: Colors.white.withValues(alpha: .96),
                      fontSize: 20,
                      fontWeight: FontWeight.w900,
                      letterSpacing: .6,
                    ),
                  ),
                  Text(
                    register ? 'CREATE YOUR ACCOUNT' : 'CARE STARTS HERE',
                    style: const TextStyle(
                      color: Color(0xFFC8E6D8),
                      fontSize: 8,
                      letterSpacing: 2.1,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                ],
              ),
            ),
          ),
          Positioned(
            right: 18,
            bottom: 36,
            child: Icon(
              Icons.eco_rounded,
              size: 44,
              color: Colors.white.withValues(alpha: .24),
            ),
          ),
        ],
      ),
    ),
  );

  Widget _leafCluster(double size, double angle) => Transform.rotate(
    angle: angle * 3.14159 / 180,
    child: SizedBox(
      width: size,
      height: size,
      child: Stack(
        children: [
          Positioned(
            left: 30,
            top: 10,
            child: _leaf(72, 33, const Color(0xFF14714D), -.6),
          ),
          Positioned(
            left: 2,
            top: 62,
            child: _leaf(78, 34, const Color(0xFF0E8054), .45),
          ),
          Positioned(
            left: 62,
            top: 75,
            child: _leaf(75, 32, const Color(0xFF0A6847), -.25),
          ),
          Positioned(
            left: 38,
            top: 112,
            child: _leaf(65, 29, const Color(0xFF1A805A), .7),
          ),
        ],
      ),
    ),
  );

  Widget _leaf(double w, double h, Color color, double angle) =>
      Transform.rotate(
        angle: angle,
        child: Container(
          width: w,
          height: h,
          decoration: BoxDecoration(
            color: color.withValues(alpha: .72),
            borderRadius: BorderRadius.only(
              topLeft: Radius.elliptical(w, h),
              topRight: Radius.circular(h),
              bottomLeft: Radius.circular(h),
              bottomRight: Radius.elliptical(w, h),
            ),
          ),
        ),
      );
}

class _BotanicalWaveClipper extends CustomClipper<Path> {
  @override
  Path getClip(Size size) => Path()
    ..lineTo(0, 0)
    ..lineTo(size.width, 0)
    ..lineTo(size.width, size.height * .68)
    ..quadraticBezierTo(
      size.width * .70,
      size.height * .83,
      size.width * .48,
      size.height * .77,
    )
    ..quadraticBezierTo(size.width * .18, size.height * .68, 0, size.height)
    ..close();
  @override
  bool shouldReclip(covariant CustomClipper<Path> oldClipper) => false;
}

class AuthScreen extends StatefulWidget {
  const AuthScreen({super.key, required this.register});
  final bool register;
  @override
  State<AuthScreen> createState() => _AuthScreenState();
}

class _AuthScreenState extends State<AuthScreen>
    with SingleTickerProviderStateMixin {
  final _formKey = GlobalKey<FormState>();
  final _name = TextEditingController();
  final _email = TextEditingController();
  final _phone = TextEditingController();
  final _password = TextEditingController();
  final _confirm = TextEditingController();
  bool _obscure = true, _confirmObscure = true, _busy = false;
  late AnimationController _entry;

  @override
  void initState() {
    super.initState();
    _entry = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 900),
    )..forward();
  }

  @override
  void dispose() {
    _entry.dispose();
    _name.dispose();
    _email.dispose();
    _phone.dispose();
    _password.dispose();
    _confirm.dispose();
    super.dispose();
  }

  Future<void> _serverSettings() async {
    final saved = await ApiService.baseUrl();
    final controller = TextEditingController(
      text: (saved ?? '').replaceFirst(RegExp(r'/api/v1/?$'), ''),
    );
    if (!mounted) {
      controller.dispose();
      return;
    }
    final value = await showDialog<String>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Connect to MediHome server'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'Paste the HTTPS ngrok forwarding URL from your computer.',
            ),
            const SizedBox(height: 14),
            TextField(
              controller: controller,
              keyboardType: TextInputType.url,
              decoration: const InputDecoration(
                hintText: 'https://your-name.ngrok-free.app',
                prefixIcon: Icon(Icons.link_rounded),
              ),
            ),
            const SizedBox(height: 8),
            const Text(
              'Do not add /api/v1. MediHome adds it automatically.',
              style: TextStyle(fontSize: 11, color: MH.muted),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () =>
                Navigator.pop(dialogContext, controller.text.trim()),
            child: const Text('Save connection'),
          ),
        ],
      ),
    );
    if (value != null && value.isNotEmpty) {
      try {
        await ApiService.setBaseUrl(value);
        if (!mounted) return;
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Server address saved. You can now sign in.'),
            behavior: SnackBarBehavior.floating,
          ),
        );
      } catch (e) {
        if (!mounted) return;
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(e.toString().replaceFirst('Exception: ', '')),
            behavior: SnackBarBehavior.floating,
          ),
        );
      }
    }
    controller.dispose();
  }

  Future<void> _submit() async {
    if (!_formKey.currentState!.validate()) return;
    setState(() => _busy = true);
    try {
      if (widget.register) {
        final message = await ApiService.register(
          _name.text.trim(),
          _email.text.trim(),
          _phone.text.trim(),
          _password.text,
        );
        if (!mounted) return;
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(message),
            behavior: SnackBarBehavior.floating,
            duration: const Duration(seconds: 6),
          ),
        );
        Navigator.of(context)
            .pushReplacement(_softRoute(const AuthScreen(register: false)));
      } else {
        final user = await ApiService.login(_email.text.trim(), _password.text);
        await PushNotificationService.registerDevice();
        if (!mounted) return;
        Navigator.of(context)
            .pushReplacement(_softRoute(DashboardScreen(user: user)));
      }
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(e.toString().replaceFirst('Exception: ', '')),
          behavior: SnackBarBehavior.floating,
        ),
      );
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _accountRecovery({required bool resend}) async {
    final controller = TextEditingController(text: _email.text.trim());
    final email = await showDialog<String>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: Text(
          resend ? 'Resend verification link' : 'Reset your password',
        ),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              resend
                  ? 'Enter the email address you used to register. We will send a fresh verification link if your account still needs verification.'
                  : 'Enter the email address linked to your MediHome account. If an eligible account exists, we will send password reset instructions.',
            ),
            const SizedBox(height: 14),
            TextField(
              controller: controller,
              keyboardType: TextInputType.emailAddress,
              textCapitalization: TextCapitalization.none,
              decoration: const InputDecoration(
                hintText: 'Email address',
                prefixIcon: Icon(Icons.mail_outline_rounded),
              ),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () =>
                Navigator.pop(dialogContext, controller.text.trim()),
            child: Text(resend ? 'Send link' : 'Send reset instructions'),
          ),
        ],
      ),
    );
    controller.dispose();
    if (email == null || email.isEmpty || !email.contains('@')) return;
    try {
      final message = resend
          ? await ApiService.resendVerification(email)
          : await ApiService.requestPasswordReset(email);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(message), behavior: SnackBarBehavior.floating),
      );
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(e.toString().replaceFirst('Exception: ', '')),
          behavior: SnackBarBehavior.floating,
        ),
      );
    }
  }

  void _switchMode() =>
      Navigator.of(context)
          .pushReplacement(_softRoute(AuthScreen(register: !widget.register)));

  @override
  Widget build(BuildContext context) {
    final register = widget.register;
    return Scaffold(
      backgroundColor: MH.pale,
      body: SafeArea(
        child: LayoutBuilder(
          builder: (context, constraints) => SingleChildScrollView(
            physics: const BouncingScrollPhysics(),
            child: ConstrainedBox(
              constraints: BoxConstraints(minHeight: constraints.maxHeight),
              child: Column(
                children: [
                  Stack(
                    children: [
                      _LeafHeader(register: register),
                      Positioned(
                        left: 8,
                        top: 7,
                        child: IconButton(
                          onPressed: () => Navigator.of(
                            context,
                          ).pushReplacement(_softRoute(const SplashScreen())),
                          icon: const Icon(
                            Icons.arrow_back_ios_new_rounded,
                            color: Colors.white,
                            size: 19,
                          ),
                        ),
                      ),
                      Positioned(
                        right: 8,
                        top: 7,
                        child: IconButton(
                          tooltip: 'Server connection',
                          onPressed: _serverSettings,
                          icon: const Icon(
                            Icons.settings_rounded,
                            color: Colors.white,
                            size: 21,
                          ),
                        ),
                      ),
                    ],
                  ),
                  FadeTransition(
                    opacity: CurvedAnimation(
                      parent: _entry,
                      curve: Curves.easeOut,
                    ),
                    child: SlideTransition(
                      position:
                          Tween<Offset>(
                            begin: const Offset(0, .10),
                            end: Offset.zero,
                          ).animate(
                            CurvedAnimation(
                              parent: _entry,
                              curve: Curves.easeOutCubic,
                            ),
                          ),
                      child: Padding(
                        padding: const EdgeInsets.fromLTRB(24, 0, 24, 26),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.center,
                          children: [
                            const SizedBox(height: 1),
                            Text(
                              register ? 'Create your account' : 'Welcome back',
                              style: const TextStyle(
                                fontSize: 22,
                                color: MH.ink,
                                fontWeight: FontWeight.w900,
                                letterSpacing: -.5,
                              ),
                            ),
                            const SizedBox(height: 5),
                            Text(
                              register
                                  ? 'Your care journey starts with MediHome'
                                  : 'Login to your account',
                              style: const TextStyle(
                                fontSize: 11.5,
                                color: MH.muted,
                              ),
                            ),
                            const SizedBox(height: 23),
                            Form(
                              key: _formKey,
                              child: Column(
                                children: [
                                  if (register) ...[
                                    _input(
                                      _name,
                                      'Full name',
                                      Icons.person_rounded,
                                      validator: (v) =>
                                          (v == null || v.trim().length < 2)
                                          ? 'Enter your full name'
                                          : null,
                                    ),
                                    const SizedBox(height: 12),
                                  ],
                                  _input(
                                    _email,
                                    'Enter email',
                                    Icons.mail_rounded,
                                    keyboard: TextInputType.emailAddress,
                                    validator: (v) =>
                                        (v == null || !v.contains('@'))
                                        ? 'Enter a valid email'
                                        : null,
                                  ),
                                  if (register) ...[
                                    const SizedBox(height: 12),
                                    _input(
                                      _phone,
                                      'Phone number',
                                      Icons.phone_rounded,
                                      keyboard: TextInputType.phone,
                                      validator: (v) =>
                                          (v == null || v.trim().length < 7)
                                          ? 'Enter a valid phone number'
                                          : null,
                                    ),
                                  ],
                                  const SizedBox(height: 12),
                                  _passwordInput(
                                    _password,
                                    'Password',
                                    _obscure,
                                    () => setState(() => _obscure = !_obscure),
                                    validator: (v) =>
                                        (v == null ||
                                            v.length < (register ? 10 : 1))
                                        ? (register
                                              ? 'Use at least 10 characters'
                                              : 'Enter your password')
                                        : null,
                                  ),
                                  if (register) ...[
                                    const SizedBox(height: 12),
                                    _passwordInput(
                                      _confirm,
                                      'Confirm password',
                                      _confirmObscure,
                                      () => setState(
                                        () =>
                                            _confirmObscure = !_confirmObscure,
                                      ),
                                      validator: (v) => v != _password.text
                                          ? 'Passwords do not match'
                                          : null,
                                    ),
                                  ],
                                ],
                              ),
                            ),
                            if (!register) ...[
                              const SizedBox(height: 8),
                              Align(
                                alignment: Alignment.centerRight,
                                child: Text(
                                  'Your account is protected by MediHome',
                                  style: TextStyle(
                                    color: MH.muted,
                                    fontSize: 10,
                                  ),
                                ),
                              ),
                            ],
                            const SizedBox(height: 25),
                            SizedBox(
                              width: double.infinity,
                              height: 52,
                              child: FilledButton(
                                style: FilledButton.styleFrom(
                                  backgroundColor: MH.green,
                                  elevation: 3,
                                  shadowColor: MH.green.withValues(alpha: .25),
                                  shape: RoundedRectangleBorder(
                                    borderRadius: BorderRadius.circular(30),
                                  ),
                                ),
                                onPressed: _busy ? null : _submit,
                                child: _busy
                                    ? const SizedBox(
                                        width: 20,
                                        height: 20,
                                        child: CircularProgressIndicator(
                                          strokeWidth: 2,
                                          color: Colors.white,
                                        ),
                                      )
                                    : Text(
                                        register ? 'Sign Up' : 'Login',
                                        style: const TextStyle(
                                          fontWeight: FontWeight.w900,
                                          fontSize: 14,
                                        ),
                                      ),
                              ),
                            ),
                            if (!register) ...[
                              const SizedBox(height: 12),
                              Wrap(
                                alignment: WrapAlignment.center,
                                spacing: 18,
                                runSpacing: 8,
                                children: [
                                  TextButton(
                                    onPressed: _busy
                                        ? null
                                        : () => _accountRecovery(resend: false),
                                    child: const Text('Forgot password?'),
                                  ),
                                  TextButton(
                                    onPressed: _busy
                                        ? null
                                        : () => _accountRecovery(resend: true),
                                    child: const Text(
                                      'Resend verification link',
                                    ),
                                  ),
                                ],
                              ),
                            ],
                            const SizedBox(height: 17),
                            Row(
                              mainAxisAlignment: MainAxisAlignment.center,
                              children: [
                                Text(
                                  register
                                      ? 'Already have an account? '
                                      : 'Don’t have an account? ',
                                  style: const TextStyle(
                                    color: MH.muted,
                                    fontSize: 11,
                                  ),
                                ),
                                GestureDetector(
                                  onTap: _switchMode,
                                  child: Text(
                                    register ? 'Log in' : 'Signup',
                                    style: const TextStyle(
                                      color: MH.deepGreen,
                                      fontSize: 11,
                                      fontWeight: FontWeight.w900,
                                      decoration: TextDecoration.underline,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 17),
                            Text(
                              'SECURE  •  CONNECTED  •  HERE FOR YOU',
                              style: TextStyle(
                                color: MH.muted.withValues(alpha: .85),
                                fontSize: 8,
                                letterSpacing: 1.2,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _input(
    TextEditingController controller,
    String hint,
    IconData icon, {
    TextInputType? keyboard,
    String? Function(String?)? validator,
  }) => TextFormField(
    controller: controller,
    keyboardType: keyboard,
    textCapitalization: keyboard == TextInputType.emailAddress
        ? TextCapitalization.none
        : TextCapitalization.words,
    validator: validator,
    decoration: InputDecoration(
      hintText: hint,
      prefixIcon: Icon(icon, size: 17),
    ),
  );

  Widget _passwordInput(
    TextEditingController controller,
    String hint,
    bool hidden,
    VoidCallback toggle, {
    String? Function(String?)? validator,
  }) => TextFormField(
    controller: controller,
    obscureText: hidden,
    validator: validator,
    decoration: InputDecoration(
      hintText: hint,
      prefixIcon: const Icon(Icons.lock_rounded, size: 17),
      suffixIcon: IconButton(
        onPressed: toggle,
        icon: Icon(
          hidden ? Icons.visibility_off_rounded : Icons.visibility_rounded,
          size: 18,
        ),
      ),
    ),
  );
}
