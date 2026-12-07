import 'package:flutter/material.dart';

import 'api_service.dart';
import 'care_screens.dart';
import 'professional_screen.dart';
import 'ai_assistant_screen.dart';
import 'facility_directory_screen.dart';

const _navy = Color(0xFF10243A),
    _blue = Color(0xFF176B70),
    _teal = Color(0xFF24A58A),
    _mint = Color(0xFFE7F5F0),
    _canvas = Color(0xFFF5F8F7),
    _muted = Color(0xFF75858D),
    _line = Color(0xFFE5ECE9);

Widget _patientInitials(String name) => Container(
  width: 102,
  height: 128,
  color: _mint,
  alignment: Alignment.center,
  child: Text(
    name.trim().isEmpty ? 'P' : name.trim()[0].toUpperCase(),
    style: const TextStyle(
      color: _blue,
      fontSize: 42,
      fontWeight: FontWeight.w900,
    ),
  ),
);

class DashboardScreen extends StatefulWidget {
  const DashboardScreen({super.key, required this.user});
  final Map<String, dynamic> user;
  @override
  State<DashboardScreen> createState() => _DashboardScreenState();
}

class _DashboardScreenState extends State<DashboardScreen> {
  Map<String, dynamic> _stats = {};
  bool _loading = true;
  String? _error;
  int _tab = 0;
  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final result = await ApiService.dashboard(workspace: _role);
      if (!mounted) return;
      final current = Map<String, dynamic>.from(result['user'] as Map? ?? {});
      setState(() {
        if (current['role'] != null) widget.user['role'] = current['role'];
        if (current['activeRole'] != null)
          widget.user['activeRole'] = current['activeRole'];
        _stats = Map<String, dynamic>.from(result['stats'] as Map? ?? {});
        _loading = false;
        _error = null;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = e.toString().replaceFirst('Exception: ', '');
      });
    }
  }

  String get _role =>
      (widget.user['activeRole'] ?? widget.user['role'] ?? 'patient')
          .toString();
  String get _firstName =>
      (widget.user['name'] ?? 'there').toString().split(' ').first;

  Future<void> _switchWorkspace(String mode) async {
    try {
      final result = await ApiService.switchWorkspace(mode);
      if (!mounted) return;
      setState(() {
        widget.user['activeRole'] = result['activeRole'];
        widget.user['role'] = result['role'] ?? widget.user['role'];
        _tab = 0;
      });
      await _load();
      if (mounted)
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              result['message']?.toString() ?? 'Workspace changed.',
            ),
          ),
        );
    } catch (e) {
      if (mounted)
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))),
        );
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_role == 'professional')
      return ProfessionalWorkspaceScreen(
        user: widget.user,
        onSwitchToPatient: () => _switchWorkspace('patient'),
      );
    if (_role != 'patient')
      return _RoleWorkspace(
        user: widget.user,
        stats: _stats,
        loading: _loading,
        error: _error,
        onRefresh: _load,
        onSwitchToPatient: () => _switchWorkspace('patient'),
      );
    final pages = [
      _PatientHome(
        name: _firstName,
        profilePicture: widget.user['profilePicture']?.toString(),
        stats: _stats,
        loading: _loading,
        error: _error,
        onRefresh: _load,
        onNavigate: (i) => setState(() => _tab = i),
        canSwitchWorkspace: widget.user['role'] == 'professional',
        onSwitchWorkspace: () => _switchWorkspace('professional'),
      ),
      const AppointmentsScreen(),
      const PatientFeatureScreen(feature: 'records'),
      const MessagesScreen(),
      PatientFeatureScreen(
        feature: 'profile',
        onSwitchWorkspace: _switchWorkspace,
        onApplicationSubmitted: () {
          setState(() {
            widget.user['role'] = 'professional';
            widget.user['activeRole'] = 'patient';
          });
          _load();
        },
      ),
    ];
    return Scaffold(
      backgroundColor: _canvas,
      body: IndexedStack(index: _tab, children: pages),
      bottomNavigationBar: NavigationBar(
        height: 68,
        selectedIndex: _tab,
        backgroundColor: Colors.white,
        indicatorColor: _mint,
        onDestinationSelected: (i) => setState(() => _tab = i),
        destinations: const [
          NavigationDestination(
            icon: Icon(Icons.home_outlined),
            selectedIcon: Icon(Icons.home_rounded),
            label: 'Home',
          ),
          NavigationDestination(
            icon: Icon(Icons.calendar_month_outlined),
            selectedIcon: Icon(Icons.calendar_month_rounded),
            label: 'Visits',
          ),
          NavigationDestination(
            icon: Icon(Icons.folder_open_outlined),
            selectedIcon: Icon(Icons.folder_rounded),
            label: 'Records',
          ),
          NavigationDestination(
            icon: Icon(Icons.chat_bubble_outline_rounded),
            selectedIcon: Icon(Icons.chat_bubble_rounded),
            label: 'Messages',
          ),
          NavigationDestination(
            icon: Icon(Icons.person_outline_rounded),
            selectedIcon: Icon(Icons.person_rounded),
            label: 'Profile',
          ),
        ],
      ),
    );
  }
}

class _PatientHome extends StatelessWidget {
  const _PatientHome({
    required this.name,
    required this.profilePicture,
    required this.stats,
    required this.loading,
    required this.error,
    required this.onRefresh,
    required this.onNavigate,
    required this.canSwitchWorkspace,
    required this.onSwitchWorkspace,
  });
  final String name;
  final String? profilePicture;
  final Map<String, dynamic> stats;
  final bool loading;
  final String? error;
  final Future<void> Function() onRefresh;
  final ValueChanged<int> onNavigate;
  final bool canSwitchWorkspace;
  final VoidCallback onSwitchWorkspace;
  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: _canvas,
    body: SafeArea(
      child: RefreshIndicator(
        onRefresh: onRefresh,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(20, 13, 20, 25),
          children: [
            Row(
              children: [
                Container(
                  width: 41,
                  height: 41,
                  decoration: BoxDecoration(
                    gradient: const LinearGradient(colors: [_blue, _teal]),
                    borderRadius: BorderRadius.circular(13),
                  ),
                  child: const Icon(
                    Icons.health_and_safety_rounded,
                    color: Colors.white,
                    size: 24,
                  ),
                ),
                const SizedBox(width: 10),
                IconButton(
                  tooltip: 'All patient features',
                  onPressed: () => _openPatientTools(context),
                  icon: const Icon(Icons.grid_view_rounded, color: _blue),
                ),
                const SizedBox(width: 2),
                const Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'MediHome',
                      style: TextStyle(
                        color: _navy,
                        fontSize: 18,
                        fontWeight: FontWeight.w900,
                        letterSpacing: -.5,
                      ),
                    ),
                    Text(
                      'YOUR CARE, CONNECTED',
                      style: TextStyle(
                        color: _muted,
                        fontSize: 14,
                        letterSpacing: 1.3,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                  ],
                ),
                const Spacer(),
                IconButton(
                  tooltip: 'MediHome AI Care Assistant',
                  onPressed: () => Navigator.push(
                    context,
                    MaterialPageRoute(
                      builder: (_) => const AiAssistantScreen(),
                    ),
                  ),
                  icon: const Icon(Icons.auto_awesome_rounded, color: _teal),
                ),
                if (canSwitchWorkspace)
                  IconButton(
                    tooltip: 'Switch to Professional workspace',
                    onPressed: onSwitchWorkspace,
                    icon: const Icon(Icons.swap_horiz_rounded, color: _blue),
                  ),
                IconButton(
                  onPressed: () => _showProfile(context, name),
                  icon: const CircleAvatar(
                    radius: 18,
                    backgroundColor: _mint,
                    child: Icon(
                      Icons.person_outline_rounded,
                      color: _blue,
                      size: 20,
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 22),
            Container(
              padding: const EdgeInsets.all(21),
              decoration: BoxDecoration(
                gradient: const LinearGradient(
                  colors: [_navy, Color(0xFF155B61)],
                  begin: Alignment.topLeft,
                  end: Alignment.bottomRight,
                ),
                borderRadius: BorderRadius.circular(25),
                boxShadow: [
                  BoxShadow(
                    color: _navy.withValues(alpha: .13),
                    blurRadius: 20,
                    offset: const Offset(0, 9),
                  ),
                ],
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 6,
                        ),
                        decoration: BoxDecoration(
                          color: Colors.white.withValues(alpha: .12),
                          borderRadius: BorderRadius.circular(30),
                        ),
                        child: const Text(
                          'PATIENT SPACE',
                          style: TextStyle(
                            color: Color(0xFFB9F0DE),
                            fontSize: 13,
                            letterSpacing: 1.1,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                      ),
                      const Spacer(),
                      const Icon(
                        Icons.verified_user_outlined,
                        color: Color(0xFFB9F0DE),
                        size: 18,
                      ),
                    ],
                  ),
                  const SizedBox(height: 17),
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.center,
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Good morning, $name',
                              style: TextStyle(
                                color: Colors.white.withValues(alpha: .82),
                                fontSize: 13,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                            const SizedBox(height: 7),
                            const Text.rich(
                              TextSpan(
                                children: [
                                  TextSpan(text: 'Take care of your '),
                                  TextSpan(
                                    text: 'health.',
                                    style: TextStyle(color: Color(0xFF8FE0C4)),
                                  ),
                                ],
                              ),
                              style: TextStyle(
                                color: Colors.white,
                                fontSize: 23,
                                fontWeight: FontWeight.w900,
                                height: 1.18,
                              ),
                            ),
                            const SizedBox(height: 7),
                            Text(
                              'Trusted care, closer to home.',
                              style: TextStyle(
                                color: Colors.white.withValues(alpha: .78),
                                fontSize: 12,
                                height: 1.4,
                              ),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(width: 8),
                      FutureBuilder<String>(
                        future: ApiService.imageUrl(profilePicture),
                        builder: (context, photo) => ClipRRect(
                          borderRadius: BorderRadius.circular(18),
                          child: photo.hasData && photo.data!.isNotEmpty
                              ? Image.network(
                                  photo.data!,
                                  width: 102,
                                  height: 128,
                                  fit: BoxFit.cover,
                                  headers: const {
                                    'ngrok-skip-browser-warning': 'true',
                                  },
                                  errorBuilder: (_, __, ___) =>
                                      _patientInitials(name),
                                )
                              : _patientInitials(name),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 19),
                  Row(
                    children: [
                      Expanded(
                        child: _HeroAction(
                          icon: Icons.calendar_month_rounded,
                          label: 'Book appointment',
                          onTap: () => onNavigate(1),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: _HeroAction(
                          icon: Icons.medication_rounded,
                          label: 'Find medicine',
                          onTap: () => Navigator.push(
                            context,
                            MaterialPageRoute(
                              builder: (_) => const MedicineScreen(),
                            ),
                          ),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(height: 20),
            TextField(
              readOnly: true,
              onTap: () => Navigator.push(
                context,
                MaterialPageRoute(builder: (_) => const AppointmentsScreen()),
              ),
              decoration: InputDecoration(
                hintText: 'Search doctors, specialties and care',
                prefixIcon: const Icon(Icons.search_rounded, color: _blue),
                suffixIcon: IconButton(
                  onPressed: () => Navigator.push(
                    context,
                    MaterialPageRoute(
                      builder: (_) => const AppointmentsScreen(),
                    ),
                  ),
                  icon: const Icon(Icons.tune_rounded, color: _blue),
                ),
                filled: true,
                fillColor: Colors.white,
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(15),
                  borderSide: BorderSide.none,
                ),
              ),
            ),
            const SizedBox(height: 22),
            Row(
              children: [
                const Expanded(
                  child: Text(
                    'Our services',
                    style: TextStyle(
                      color: _navy,
                      fontSize: 19,
                      fontWeight: FontWeight.w900,
                    ),
                  ),
                ),
                TextButton(
                  onPressed: () => _openPatientTools(context),
                  child: const Text('View all'),
                ),
              ],
            ),
            const SizedBox(height: 8),
            GridView.count(
              crossAxisCount: 4,
              shrinkWrap: true,
              physics: const NeverScrollableScrollPhysics(),
              crossAxisSpacing: 8,
              mainAxisSpacing: 8,
              childAspectRatio: .78,
              children: [
                _ServiceShortcut(
                  icon: Icons.favorite_outline_rounded,
                  title: 'Consult',
                  subtitle: 'Talk to a doctor',
                  onTap: () => onNavigate(1),
                ),
                _ServiceShortcut(
                  icon: Icons.science_outlined,
                  title: 'Lab tests',
                  subtitle: 'Book a test',
                  onTap: () => Navigator.push(
                    context,
                    MaterialPageRoute(
                      builder: (_) =>
                          const PatientFeatureScreen(feature: 'facilities'),
                    ),
                  ),
                ),
                _ServiceShortcut(
                  icon: Icons.medication_outlined,
                  title: 'Medicine',
                  subtitle: 'Order medicine',
                  onTap: () => Navigator.push(
                    context,
                    MaterialPageRoute(builder: (_) => const MedicineScreen()),
                  ),
                ),
                _ServiceShortcut(
                  icon: Icons.health_and_safety_outlined,
                  title: 'Checkup',
                  subtitle: 'Health services',
                  onTap: () => Navigator.push(
                    context,
                    MaterialPageRoute(
                      builder: (_) =>
                          const PatientFeatureScreen(feature: 'facilities'),
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 20),
            Row(
              children: [
                const Expanded(
                  child: Text(
                    'Upcoming appointment',
                    style: TextStyle(
                      color: _navy,
                      fontSize: 19,
                      fontWeight: FontWeight.w900,
                    ),
                  ),
                ),
                TextButton(
                  onPressed: () => onNavigate(1),
                  child: const Text('See all'),
                ),
              ],
            ),
            FutureBuilder<List<Map<String, dynamic>>>(
              future: ApiService.appointments(),
              builder: (context, snapshot) {
                final rows = snapshot.data ?? [];
                if (snapshot.connectionState == ConnectionState.waiting) {
                  return const Padding(
                    padding: EdgeInsets.all(18),
                    child: Center(
                      child: CircularProgressIndicator(
                        strokeWidth: 2,
                        color: _teal,
                      ),
                    ),
                  );
                }
                if (rows.isEmpty)
                  return Container(
                    padding: const EdgeInsets.all(16),
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(16),
                      border: Border.all(color: _line),
                    ),
                    child: Row(
                      children: [
                        const Icon(
                          Icons.calendar_today_rounded,
                          color: _blue,
                          size: 25,
                        ),
                        const SizedBox(width: 12),
                        const Expanded(
                          child: Text(
                            'No upcoming appointment yet. Book a consultation when you need care.',
                            style: TextStyle(
                              color: _muted,
                              fontSize: 12,
                              height: 1.45,
                            ),
                          ),
                        ),
                        IconButton(
                          onPressed: () => onNavigate(1),
                          icon: const Icon(
                            Icons.arrow_forward_rounded,
                            color: _blue,
                          ),
                        ),
                      ],
                    ),
                  );
                final a = rows.first;
                final when = dateLabel(
                  a['appointment_at'] ?? a['scheduled_at'],
                );
                return Container(
                  padding: const EdgeInsets.all(15),
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(17),
                    border: Border.all(color: _line),
                    boxShadow: [
                      BoxShadow(
                        color: _navy.withValues(alpha: .04),
                        blurRadius: 12,
                        offset: const Offset(0, 4),
                      ),
                    ],
                  ),
                  child: Row(
                    children: [
                      const CircleAvatar(
                        radius: 25,
                        backgroundColor: _mint,
                        child: Icon(
                          Icons.person_rounded,
                          color: _blue,
                          size: 27,
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              (a['provider_name'] ?? 'Healthcare professional')
                                  .toString(),
                              style: const TextStyle(
                                color: _navy,
                                fontSize: 14,
                                fontWeight: FontWeight.w800,
                              ),
                            ),
                            Text(
                              (a['profession'] ??
                                      a['specialization'] ??
                                      'Consultation')
                                  .toString(),
                              style: const TextStyle(
                                color: _muted,
                                fontSize: 12,
                              ),
                            ),
                            const SizedBox(height: 5),
                            Text(
                              when,
                              style: const TextStyle(
                                color: _blue,
                                fontSize: 11,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ],
                        ),
                      ),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 9,
                          vertical: 6,
                        ),
                        decoration: BoxDecoration(
                          color: _mint,
                          borderRadius: BorderRadius.circular(20),
                        ),
                        child: Text(
                          (a['status'] ?? 'Pending').toString(),
                          style: const TextStyle(
                            color: _blue,
                            fontSize: 10,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                      ),
                    ],
                  ),
                );
              },
            ),
            const SizedBox(height: 20),
            Row(
              children: [
                const Expanded(
                  child: Text(
                    'Health insights',
                    style: TextStyle(
                      color: _navy,
                      fontSize: 19,
                      fontWeight: FontWeight.w900,
                    ),
                  ),
                ),
                TextButton(
                  onPressed: () => _openPatientTools(context),
                  child: const Text('View all'),
                ),
              ],
            ),
            Container(
              padding: const EdgeInsets.all(15),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(17),
                border: Border.all(color: _line),
              ),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text(
                          'Small steps for a healthier heart',
                          style: TextStyle(
                            color: _navy,
                            fontSize: 14,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                        const SizedBox(height: 5),
                        const Text(
                          'Build healthy habits with regular checkups, movement and balanced meals.',
                          style: TextStyle(
                            color: _muted,
                            fontSize: 12,
                            height: 1.45,
                          ),
                        ),
                        const SizedBox(height: 7),
                        const Text(
                          'HEALTH & WELLNESS',
                          style: TextStyle(
                            color: _blue,
                            fontSize: 10,
                            fontWeight: FontWeight.w800,
                            letterSpacing: .7,
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 10),
                  Container(
                    width: 78,
                    height: 78,
                    decoration: BoxDecoration(
                      color: _mint,
                      borderRadius: BorderRadius.circular(16),
                    ),
                    child: const Icon(
                      Icons.favorite_rounded,
                      color: _teal,
                      size: 42,
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 24),
            Row(
              children: [
                const Expanded(
                  child: Text(
                    'Your overview',
                    style: TextStyle(
                      color: _navy,
                      fontSize: 18,
                      fontWeight: FontWeight.w900,
                    ),
                  ),
                ),
                if (loading)
                  const SizedBox(
                    width: 15,
                    height: 15,
                    child: CircularProgressIndicator(
                      strokeWidth: 2,
                      color: _teal,
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 12),
            if (error != null)
              _ErrorCard(message: error!, retry: onRefresh)
            else if (loading)
              const SizedBox(height: 64)
            else
              Row(
                children: [
                  Expanded(
                    child: _MetricCard(
                      icon: Icons.calendar_month_outlined,
                      label: 'Appointments',
                      value: _value('appointments'),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: _MetricCard(
                      icon: Icons.home_work_outlined,
                      label: 'Home visits',
                      value: _value('homeVisits'),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: _MetricCard(
                      icon: Icons.shopping_bag_outlined,
                      label: 'Orders',
                      value: _value('orders'),
                    ),
                  ),
                ],
              ),
            const SizedBox(height: 25),
            const Text(
              'What would you like to do?',
              style: TextStyle(
                color: _navy,
                fontSize: 18,
                fontWeight: FontWeight.w900,
              ),
            ),
            const SizedBox(height: 13),
            _QuickAction(
              icon: Icons.medical_services_outlined,
              color: _blue,
              title: 'Find a healthcare professional',
              subtitle: 'Browse verified doctors, nurses and specialists',
              onTap: () => Navigator.push(
                context,
                MaterialPageRoute(builder: (_) => const AppointmentsScreen()),
              ),
            ),
            _QuickAction(
              icon: Icons.home_rounded,
              color: _teal,
              title: 'Request a home visit',
              subtitle: 'Get professional care at your location',
              onTap: () => Navigator.push(
                context,
                MaterialPageRoute(builder: (_) => const HomeVisitsScreen()),
              ),
            ),
            _QuickAction(
              icon: Icons.receipt_long_outlined,
              color: const Color(0xFFB27B39),
              title: 'Track medicine orders',
              subtitle: 'View order progress and pharmacy updates',
              onTap: () => Navigator.push(
                context,
                MaterialPageRoute(builder: (_) => const OrdersScreen()),
              ),
            ),
            const SizedBox(height: 16),
            Container(
              padding: const EdgeInsets.all(15),
              decoration: BoxDecoration(
                color: _mint,
                borderRadius: BorderRadius.circular(18),
              ),
              child: const Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Icon(Icons.shield_outlined, color: _blue, size: 20),
                  SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      'Your care information is private. Medical records are shared with professionals only when you grant access.',
                      style: TextStyle(color: _blue, fontSize: 13, height: 1.5),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    ),
  );

  String _value(String key) => (stats[key] ?? 0).toString();
}

class _ServiceShortcut extends StatelessWidget {
  const _ServiceShortcut({
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.onTap,
  });
  final IconData icon;
  final String title;
  final String subtitle;
  final VoidCallback onTap;
  @override
  Widget build(BuildContext context) => InkWell(
    borderRadius: BorderRadius.circular(15),
    onTap: onTap,
    child: Container(
      padding: const EdgeInsets.fromLTRB(5, 12, 5, 9),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(15),
        border: Border.all(color: _line),
      ),
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Icon(icon, color: _blue, size: 25),
          const SizedBox(height: 8),
          Text(
            title,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(
              color: _navy,
              fontSize: 11,
              fontWeight: FontWeight.w800,
            ),
          ),
          const SizedBox(height: 3),
          Text(
            subtitle,
            maxLines: 2,
            textAlign: TextAlign.center,
            style: const TextStyle(color: _muted, fontSize: 10, height: 1.2),
          ),
        ],
      ),
    ),
  );
}

class _HeroAction extends StatelessWidget {
  const _HeroAction({
    required this.icon,
    required this.label,
    required this.onTap,
  });
  final IconData icon;
  final String label;
  final VoidCallback onTap;
  @override
  Widget build(BuildContext context) => Material(
    color: Colors.white.withValues(alpha: .13),
    borderRadius: BorderRadius.circular(14),
    child: InkWell(
      borderRadius: BorderRadius.circular(14),
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 12),
        child: Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Icon(icon, color: Colors.white, size: 17),
            const SizedBox(width: 7),
            Flexible(
              child: Text(
                label,
                style: const TextStyle(
                  color: Colors.white,
                  fontSize: 13,
                  fontWeight: FontWeight.w800,
                ),
              ),
            ),
          ],
        ),
      ),
    ),
  );
}

class _MetricCard extends StatelessWidget {
  const _MetricCard({
    required this.icon,
    required this.label,
    required this.value,
  });
  final IconData icon;
  final String label, value;
  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.fromLTRB(11, 13, 8, 12),
    decoration: BoxDecoration(
      color: Colors.white,
      borderRadius: BorderRadius.circular(17),
      border: Border.all(color: _line),
    ),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Icon(icon, color: _teal, size: 19),
        const SizedBox(height: 10),
        Text(
          value,
          style: const TextStyle(
            color: _navy,
            fontSize: 22,
            fontWeight: FontWeight.w900,
          ),
        ),
        const SizedBox(height: 2),
        Text(
          label,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: const TextStyle(color: _muted, fontSize: 13.5),
        ),
      ],
    ),
  );
}

class _QuickAction extends StatelessWidget {
  const _QuickAction({
    required this.icon,
    required this.color,
    required this.title,
    required this.subtitle,
    required this.onTap,
  });
  final IconData icon;
  final Color color;
  final String title, subtitle;
  final VoidCallback onTap;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 10),
    child: Material(
      color: Colors.white,
      borderRadius: BorderRadius.circular(18),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(18),
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Row(
            children: [
              Container(
                width: 45,
                height: 45,
                decoration: BoxDecoration(
                  color: color.withValues(alpha: .10),
                  borderRadius: BorderRadius.circular(14),
                ),
                child: Icon(icon, color: color, size: 23),
              ),
              const SizedBox(width: 13),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      title,
                      style: const TextStyle(
                        color: _navy,
                        fontSize: 14.5,
                        fontWeight: FontWeight.w900,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      subtitle,
                      style: const TextStyle(color: _muted, fontSize: 14.5),
                    ),
                  ],
                ),
              ),
              const Icon(
                Icons.arrow_forward_ios_rounded,
                size: 14,
                color: _muted,
              ),
            ],
          ),
        ),
      ),
    ),
  );
}

class _CareHub extends StatelessWidget {
  const _CareHub();
  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: _canvas,
    appBar: AppBar(
      title: const Text(
        'Your care',
        style: TextStyle(color: _navy, fontWeight: FontWeight.w900),
      ),
    ),
    body: ListView(
      padding: const EdgeInsets.all(18),
      children: [
        const Text(
          'Manage your healthcare in one place.',
          style: TextStyle(color: _muted, fontSize: 13),
        ),
        const SizedBox(height: 18),
        _CareTile(
          icon: Icons.calendar_month_rounded,
          title: 'Appointments',
          subtitle: 'Book and follow up with verified professionals',
          onTap: () => Navigator.push(
            context,
            MaterialPageRoute(builder: (_) => const AppointmentsScreen()),
          ),
        ),
        _CareTile(
          icon: Icons.home_work_rounded,
          title: 'Home healthcare',
          subtitle: 'Request a professional to visit you',
          onTap: () => Navigator.push(
            context,
            MaterialPageRoute(builder: (_) => const HomeVisitsScreen()),
          ),
        ),
        _CareTile(
          icon: Icons.receipt_long_rounded,
          title: 'Medicine orders',
          subtitle: 'Check order status and pharmacy details',
          onTap: () => Navigator.push(
            context,
            MaterialPageRoute(builder: (_) => const OrdersScreen()),
          ),
        ),
      ],
    ),
  );
}

class _CareTile extends StatelessWidget {
  const _CareTile({
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.onTap,
  });
  final IconData icon;
  final String title, subtitle;
  final VoidCallback onTap;
  @override
  Widget build(BuildContext context) => Container(
    margin: const EdgeInsets.only(bottom: 12),
    decoration: BoxDecoration(
      color: Colors.white,
      borderRadius: BorderRadius.circular(18),
      border: Border.all(color: _line),
    ),
    child: ListTile(
      contentPadding: const EdgeInsets.all(14),
      leading: Container(
        width: 44,
        height: 44,
        decoration: BoxDecoration(
          color: _mint,
          borderRadius: BorderRadius.circular(14),
        ),
        child: Icon(icon, color: _blue),
      ),
      title: Text(
        title,
        style: const TextStyle(color: _navy, fontWeight: FontWeight.w900),
      ),
      subtitle: Padding(
        padding: const EdgeInsets.only(top: 4),
        child: Text(
          subtitle,
          style: const TextStyle(color: _muted, fontSize: 13),
        ),
      ),
      trailing: const Icon(Icons.chevron_right_rounded, color: _muted),
      onTap: onTap,
    ),
  );
}

class _RoleWorkspace extends StatelessWidget {
  const _RoleWorkspace({
    required this.user,
    required this.stats,
    required this.loading,
    required this.error,
    required this.onRefresh,
    required this.onSwitchToPatient,
  });
  final Map<String, dynamic> user, stats;
  final bool loading;
  final String? error;
  final Future<void> Function() onRefresh;
  final VoidCallback onSwitchToPatient;
  @override
  Widget build(BuildContext context) {
    final role = (user['activeRole'] ?? user['role'] ?? '').toString();
    final name = (user['name'] ?? 'there').toString().split(' ').first;
    final config = switch (role) {
      'professional' => (
        'Professional workspace',
        'Your clinical workspace',
        'Appointments, patient requests and clinical activity.',
        Icons.medical_services_rounded,
        [
          'Appointment requests',
          'Home visit requests',
          'Patient records',
          'Prescriptions',
        ],
      ),
      'pharmacy' => (
        'Pharmacy workspace',
        'Your pharmacy at a glance',
        'Orders, medicine catalogue and stock operations.',
        Icons.local_pharmacy_rounded,
        [
          'Incoming orders',
          'Medicine catalogue',
          'Inventory and stock',
          'Patient messages',
        ],
      ),
      'institution' => (
        'Institution workspace',
        'Your facility at a glance',
        'Appointments, services, staff and patient coordination.',
        Icons.local_hospital_rounded,
        [
          'Appointments',
          'Facility services',
          'Staff and memberships',
          'Patient coordination',
        ],
      ),
      'admin' => (
        'Administrator',
        'Platform overview',
        'Monitor MediHome operations and account verification.',
        Icons.admin_panel_settings_rounded,
        [
          'Platform activity',
          'Account verification',
          'Finance and reports',
          'Audit trail',
        ],
      ),
      'courier' => (
        'Delivery partner',
        'Your delivery workspace',
        'Manage assigned deliveries and patient handovers.',
        Icons.delivery_dining_rounded,
        [
          'Assigned deliveries',
          'Collection confirmation',
          'Delivery progress',
          'Handover verification',
        ],
      ),
      _ => (
        'MediHome workspace',
        'Welcome back',
        'Your connected healthcare workspace.',
        Icons.health_and_safety_rounded,
        ['Account overview'],
      ),
    };
    return Scaffold(
      backgroundColor: _canvas,
      appBar: AppBar(
        title: const Text(
          'MediHome',
          style: TextStyle(color: _navy, fontWeight: FontWeight.w900),
        ),
        actions: [
          if (role == 'professional')
            IconButton(
              tooltip: 'Switch to Patient workspace',
              onPressed: onSwitchToPatient,
              icon: const Icon(Icons.swap_horiz_rounded),
            ),
          IconButton(
            onPressed: () => _showProfile(context, name),
            icon: const Icon(Icons.account_circle_outlined),
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: onRefresh,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(20, 12, 20, 28),
          children: [
            Container(
              padding: const EdgeInsets.all(21),
              decoration: BoxDecoration(
                gradient: const LinearGradient(
                  colors: [_navy, Color(0xFF155B61)],
                ),
                borderRadius: BorderRadius.circular(24),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Icon(config.$4, color: const Color(0xFFB9F0DE), size: 27),
                  const SizedBox(height: 14),
                  Text(
                    config.$1.toUpperCase(),
                    style: const TextStyle(
                      color: Color(0xFFB9F0DE),
                      fontSize: 13,
                      letterSpacing: 1.2,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                  const SizedBox(height: 8),
                  Text(
                    'Hello, $name',
                    style: const TextStyle(
                      color: Colors.white,
                      fontSize: 27,
                      fontWeight: FontWeight.w900,
                    ),
                  ),
                  const SizedBox(height: 7),
                  Text(
                    config.$3,
                    style: TextStyle(
                      color: Colors.white.withValues(alpha: .78),
                      fontSize: 14,
                      height: 1.5,
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 23),
            const Text(
              'Workspace overview',
              style: TextStyle(
                color: _navy,
                fontSize: 18,
                fontWeight: FontWeight.w900,
              ),
            ),
            const SizedBox(height: 12),
            if (loading)
              const Center(
                child: Padding(
                  padding: EdgeInsets.all(22),
                  child: CircularProgressIndicator(color: _teal),
                ),
              )
            else if (error != null)
              _ErrorCard(message: error!, retry: onRefresh)
            else
              Wrap(
                spacing: 10,
                runSpacing: 10,
                children: stats.entries
                    .map(
                      (e) => SizedBox(
                        width: 145,
                        child: _MetricCard(
                          icon: Icons.analytics_outlined,
                          label: _pretty(e.key),
                          value: e.value.toString(),
                        ),
                      ),
                    )
                    .toList(),
              ),
            const SizedBox(height: 24),
            Text(
              config.$2,
              style: const TextStyle(
                color: _navy,
                fontSize: 18,
                fontWeight: FontWeight.w900,
              ),
            ),
            const SizedBox(height: 12),
            ...config.$5.map(
              (item) => Container(
                margin: const EdgeInsets.only(bottom: 10),
                padding: const EdgeInsets.all(15),
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(color: _line),
                ),
                child: Row(
                  children: [
                    const Icon(Icons.circle, size: 7, color: _teal),
                    const SizedBox(width: 11),
                    Expanded(
                      child: Text(
                        item,
                        style: const TextStyle(
                          color: _navy,
                          fontSize: 14,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
            Container(
              margin: const EdgeInsets.only(top: 12),
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: _mint,
                borderRadius: BorderRadius.circular(15),
              ),
              child: const Text(
                'This mobile build currently exposes the shared account overview. Role-specific management workflows are still available in the MediHome web workspace and will be connected to the app in the next mobile API phase.',
                style: TextStyle(color: _blue, fontSize: 13, height: 1.5),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class MedicineScreen extends StatefulWidget {
  const MedicineScreen({super.key});
  @override
  State<MedicineScreen> createState() => _MedicineScreenState();
}

class _MedicineScreenState extends State<MedicineScreen> {
  final search = TextEditingController();
  List<Map<String, dynamic>> items = [];
  bool loading = true;
  String? error;
  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    search.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      loading = true;
      error = null;
    });
    try {
      final result = await ApiService.medicines(query: search.text);
      if (!mounted) return;
      setState(() {
        items = result;
        loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        error = e.toString().replaceFirst('Exception: ', '');
        loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: _canvas,
    appBar: AppBar(
      title: const Text(
        'Medicine marketplace',
        style: TextStyle(color: _navy, fontWeight: FontWeight.w900),
      ),
    ),
    body: Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(18, 8, 18, 13),
          child: TextField(
            controller: search,
            textInputAction: TextInputAction.search,
            onSubmitted: (_) => _load(),
            decoration: InputDecoration(
              hintText: 'Search medicines or ingredients',
              prefixIcon: const Icon(Icons.search_rounded),
              suffixIcon: IconButton(
                onPressed: _load,
                icon: const Icon(Icons.arrow_forward_rounded),
              ),
            ),
          ),
        ),
        Expanded(
          child: loading
              ? const Center(child: CircularProgressIndicator(color: _teal))
              : error != null
              ? Center(
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(error!, textAlign: TextAlign.center),
                        TextButton(
                          onPressed: _load,
                          child: const Text('Try again'),
                        ),
                      ],
                    ),
                  ),
                )
              : items.isEmpty
              ? const Center(child: Text('No available medicines found.'))
              : RefreshIndicator(
                  onRefresh: _load,
                  child: GridView.builder(
                    padding: const EdgeInsets.fromLTRB(15, 3, 15, 20),
                    gridDelegate:
                        const SliverGridDelegateWithFixedCrossAxisCount(
                          crossAxisCount: 2,
                          crossAxisSpacing: 11,
                          mainAxisSpacing: 11,
                          childAspectRatio: .67,
                        ),
                    itemCount: items.length,
                    itemBuilder: (context, i) => _MedicineCard(item: items[i]),
                  ),
                ),
        ),
      ],
    ),
  );
}

class _MedicineCard extends StatelessWidget {
  const _MedicineCard({required this.item});
  final Map<String, dynamic> item;
  @override
  Widget build(BuildContext context) {
    final price = (item['price'] as num?)?.toDouble() ?? 0;
    final prescription = item['requiresPrescription'] == true;
    return Container(
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(19),
        border: Border.all(color: _line),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(
            child: Container(
              width: double.infinity,
              decoration: const BoxDecoration(
                color: _mint,
                borderRadius: BorderRadius.vertical(top: Radius.circular(18)),
              ),
              child: Stack(
                children: [
                  FutureBuilder<String>(
                    future: ApiService.imageUrl(item['image']?.toString()),
                    builder: (context, snap) {
                      if (snap.hasData && snap.data!.isNotEmpty) {
                        return Positioned.fill(
                          child: ClipRRect(
                            borderRadius: const BorderRadius.vertical(
                              top: Radius.circular(18),
                            ),
                            child: Image.network(
                              snap.data!,
                              fit: BoxFit.cover,
                              headers: const {
                                'ngrok-skip-browser-warning': 'true',
                              },
                              errorBuilder: (_, __, ___) => FutureBuilder<String>(
                                future: ApiService.imageUrl(
                                  item['image']?.toString(),
                                ),
                                builder: (context, snap) {
                                  if (snap.hasData && snap.data!.isNotEmpty) {
                                    return Positioned.fill(
                                      child: ClipRRect(
                                        borderRadius:
                                            const BorderRadius.vertical(
                                              top: Radius.circular(18),
                                            ),
                                        child: Image.network(
                                          snap.data!,
                                          fit: BoxFit.cover,
                                          headers: const {
                                            'ngrok-skip-browser-warning':
                                                'true',
                                          },
                                          errorBuilder: (_, __, ___) =>
                                              const Center(
                                                child: Icon(
                                                  Icons.medication_rounded,
                                                  size: 54,
                                                  color: _blue,
                                                ),
                                              ),
                                          loadingBuilder:
                                              (
                                                context,
                                                child,
                                                progress,
                                              ) => progress == null
                                              ? child
                                              : const Center(
                                                  child:
                                                      CircularProgressIndicator(
                                                        strokeWidth: 2,
                                                        color: _teal,
                                                      ),
                                                ),
                                        ),
                                      ),
                                    );
                                  }
                                  return const Center(
                                    child: Icon(
                                      Icons.medication_rounded,
                                      size: 54,
                                      color: _blue,
                                    ),
                                  );
                                },
                              ),
                              loadingBuilder: (context, child, progress) =>
                                  progress == null
                                  ? child
                                  : const Center(
                                      child: CircularProgressIndicator(
                                        strokeWidth: 2,
                                        color: _teal,
                                      ),
                                    ),
                            ),
                          ),
                        );
                      }
                      return const Center(
                        child: Icon(
                          Icons.medication_rounded,
                          size: 54,
                          color: _blue,
                        ),
                      );
                    },
                  ),
                  Positioned(
                    left: 9,
                    top: 9,
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 7,
                        vertical: 5,
                      ),
                      decoration: BoxDecoration(
                        color: Colors.white,
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Text(
                        prescription ? 'PRESCRIPTION' : 'OTC',
                        style: const TextStyle(
                          fontSize: 14,
                          fontWeight: FontWeight.w900,
                          color: _blue,
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(11, 10, 11, 11),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  (item['name'] ?? 'Medicine').toString(),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w900,
                    color: _navy,
                  ),
                ),
                const SizedBox(height: 3),
                Text(
                  [item['strength'], item['dosageForm']]
                      .where((v) => v != null && v.toString().isNotEmpty)
                      .join(' • '),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 14, color: _muted),
                ),
                const SizedBox(height: 6),
                Text(
                  'KES ' + price.toStringAsFixed(2),
                  style: const TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.w900,
                    color: _blue,
                  ),
                ),
                const SizedBox(height: 3),
                Text(
                  'From ' + (item['supplier'] ?? 'MediHome partner').toString(),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 13, color: _muted),
                ),
                const SizedBox(height: 8),
                SizedBox(
                  width: double.infinity,
                  child: FilledButton.tonal(
                    onPressed: prescription
                        ? null
                        : () => Navigator.push(
                            context,
                            MaterialPageRoute(
                              builder: (_) =>
                                  OrderCheckoutScreen(product: item),
                            ),
                          ),
                    child: Text(prescription ? 'Prescription needed' : 'Order'),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

void _openPatientTools(BuildContext context) {
  showModalBottomSheet<void>(
    context: context,
    showDragHandle: true,
    isScrollControlled: true,
    backgroundColor: Colors.white,
    builder: (sheetContext) => SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(18, 4, 18, 24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'Your MediHome',
              style: TextStyle(
                color: _navy,
                fontSize: 21,
                fontWeight: FontWeight.w900,
              ),
            ),
            const SizedBox(height: 4),
            const Text(
              'All your care tools in one place',
              style: TextStyle(color: _muted, fontSize: 14),
            ),
            const SizedBox(height: 16),
            Flexible(
              child: ListView(
                shrinkWrap: true,
                children: [
                  _toolTile(
                    sheetContext,
                    'My appointments',
                    Icons.calendar_month_rounded,
                    () => const AppointmentsScreen(),
                  ),
                  _toolTile(
                    sheetContext,
                    'Home visits',
                    Icons.home_rounded,
                    () => const HomeVisitsScreen(),
                  ),
                  _toolTile(
                    sheetContext,
                    'Medicine marketplace',
                    Icons.medication_rounded,
                    () => const MedicineScreen(),
                  ),
                  _toolTile(
                    sheetContext,
                    'My orders & tracking',
                    Icons.local_shipping_rounded,
                    () => const OrdersScreen(),
                  ),
                  _toolTile(
                    sheetContext,
                    'My prescriptions',
                    Icons.receipt_long_rounded,
                    () => const PatientFeatureScreen(feature: 'prescriptions'),
                  ),
                  _toolTile(
                    sheetContext,
                    'Medication reminders',
                    Icons.alarm_rounded,
                    () => const PatientFeatureScreen(feature: 'medications'),
                  ),
                  _toolTile(
                    sheetContext,
                    'Medical records & consent',
                    Icons.folder_shared_rounded,
                    () => const PatientFeatureScreen(feature: 'records'),
                  ),
                  _toolTile(
                    sheetContext,
                    'Hospitals & services',
                    Icons.local_hospital_rounded,
                    () => const PatientFeatureScreen(feature: 'facilities'),
                  ),
                  _toolTile(
                    sheetContext,
                    'My profile',
                    Icons.person_rounded,
                    () => const PatientFeatureScreen(feature: 'profile'),
                  ),
                  _toolTile(
                    sheetContext,
                    'Messages',
                    Icons.chat_rounded,
                    () => const MessagesScreen(),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    ),
  );
}

Widget _toolTile(
  BuildContext context,
  String title,
  IconData icon,
  Widget Function() page,
) => ListTile(
  contentPadding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
  leading: Container(
    width: 40,
    height: 40,
    decoration: BoxDecoration(
      color: _mint,
      borderRadius: BorderRadius.circular(12),
    ),
    child: Icon(icon, color: _blue, size: 21),
  ),
  title: Text(
    title,
    style: const TextStyle(
      color: _navy,
      fontSize: 13,
      fontWeight: FontWeight.w800,
    ),
  ),
  trailing: const Icon(Icons.chevron_right_rounded, color: _muted),
  onTap: () {
    Navigator.pop(context);
    Navigator.push(context, MaterialPageRoute(builder: (_) => page()));
  },
);

class PatientFeatureScreen extends StatefulWidget {
  const PatientFeatureScreen({
    super.key,
    required this.feature,
    this.onApplicationSubmitted,
    this.onSwitchWorkspace,
  });
  final String feature;
  final VoidCallback? onApplicationSubmitted;
  final ValueChanged<String>? onSwitchWorkspace;
  @override
  State<PatientFeatureScreen> createState() => _PatientFeatureScreenState();
}

class _PatientFeatureScreenState extends State<PatientFeatureScreen> {
  Map<String, dynamic> data = {};
  bool loading = true;
  String? error;
  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> load() async {
    setState(() {
      loading = true;
      error = null;
    });
    try {
      final result = await ApiService.patientFeature(widget.feature);
      if (!mounted) return;
      setState(() {
        data = result;
        loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        error = e.toString().replaceFirst('Exception: ', '');
        loading = false;
      });
    }
  }

  String get heading => switch (widget.feature) {
    'prescriptions' => 'My prescriptions',
    'medications' => 'Medication management',
    'records' => 'Medical records',
    'facilities' => 'Hospitals & services',
    'profile' => 'My profile',
    _ => 'MediHome',
  };

  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: _canvas,
    appBar: AppBar(
      title: Text(
        heading,
        style: const TextStyle(color: _navy, fontWeight: FontWeight.w900),
      ),
      actions: [
        IconButton(onPressed: load, icon: const Icon(Icons.refresh_rounded)),
      ],
    ),
    body: loading
        ? const Center(child: CircularProgressIndicator(color: _teal))
        : error != null
        ? Center(
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    error!,
                    textAlign: TextAlign.center,
                    style: const TextStyle(color: _muted),
                  ),
                  TextButton(onPressed: load, child: const Text('Try again')),
                ],
              ),
            ),
          )
        : RefreshIndicator(
            onRefresh: load,
            child: ListView(
              padding: const EdgeInsets.all(17),
              children: _buildSections(),
            ),
          ),
  );

  List<Widget> _buildSections() {
    if (widget.feature == 'facilities') {
      return [FacilityDirectoryScreen(data: data)];
    }
    if (widget.feature == 'profile') {
      final u = Map<String, dynamic>.from(data['user'] as Map? ?? {});
      return [
        ProfileSettingsPanel(
          user: u,
          professional: Map<String, dynamic>.from(
            data['professional'] as Map? ?? {},
          ),
          application: Map<String, dynamic>.from(
            data['application'] as Map? ?? {},
          ),
          onUpdated: load,
          onApplicationSubmitted: widget.onApplicationSubmitted,
          onSwitchWorkspace: widget.onSwitchWorkspace,
        ),
      ];
    }
    final definitions = <String, List<String>>{
      'prescriptions': ['prescriptions', 'referrals'],
      'medications': ['today', 'items', 'schedules', 'history', 'refills'],
      'records': [
        'records',
        'labs',
        'documents',
        'access',
        'institutionAccess',
      ],
      'facilities': ['institutions', 'services'],
    };
    final labels = <String, String>{
      'prescriptions': 'Prescriptions issued to you',
      'referrals': 'Pharmacy prescription referrals',
      'today': 'Today’s medication reminders',
      'items': 'Active prescribed medicines',
      'schedules': 'Your reminder schedules',
      'history': 'Dose history',
      'refills': 'Refill requests',
      'records': 'Clinical records',
      'labs': 'Laboratory requests and results',
      'documents': 'Medical documents',
      'access': 'Professionals with record access',
      'institutionAccess': 'Institution access requests',
      'institutions': 'Approved healthcare facilities',
      'services': 'Available facility services',
    };
    final out = <Widget>[
      _featureHero(heading, _featureDescription(widget.feature)),
    ];
    for (final key in definitions[widget.feature] ?? <String>[]) {
      final rows = (data[key] as List? ?? [])
          .whereType<Map>()
          .map((e) => Map<String, dynamic>.from(e))
          .toList();
      out.add(_sectionHeading(labels[key] ?? key, rows.length));
      if (rows.isEmpty) {
        out.add(_emptyFeature('Nothing to display here yet.'));
      } else {
        for (final row in rows) {
          out.add(_recordCard(key, row));
        }
      }
    }
    if (widget.feature == 'records')
      out.add(MedicalDocumentUploadPanel(onUploaded: load));
    if (widget.feature == 'records')
      out.add(
        _RecordAccessPanel(
          access: (data['access'] as List? ?? [])
              .whereType<Map>()
              .map((e) => Map<String, dynamic>.from(e))
              .toList(),
          onChanged: load,
        ),
      );
    if (widget.feature == 'records')
      out.add(
        const Padding(
          padding: EdgeInsets.only(top: 14),
          child: Text(
            'Medical records are created by healthcare professionals after care is provided. You control who can access your records.',
            style: TextStyle(color: _muted, fontSize: 13, height: 1.5),
          ),
        ),
      );
    if (widget.feature == 'medications')
      out.add(
        const Padding(
          padding: EdgeInsets.only(top: 14),
          child: Text(
            'Follow the directions on your clinician-issued prescription. This screen displays your current prescription and reminder information.',
            style: TextStyle(color: _muted, fontSize: 13, height: 1.5),
          ),
        ),
      );
    return out;
  }

  Widget _featureHero(String title, String subtitle) => Container(
    margin: const EdgeInsets.only(bottom: 17),
    padding: const EdgeInsets.all(19),
    decoration: BoxDecoration(
      gradient: const LinearGradient(colors: [_navy, Color(0xFF155B61)]),
      borderRadius: BorderRadius.circular(20),
    ),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const Icon(
          Icons.health_and_safety_rounded,
          color: Color(0xFFB9F0DE),
          size: 25,
        ),
        const SizedBox(height: 10),
        Text(
          title,
          style: const TextStyle(
            color: Colors.white,
            fontSize: 19,
            fontWeight: FontWeight.w900,
          ),
        ),
        const SizedBox(height: 5),
        Text(
          subtitle,
          style: TextStyle(
            color: Colors.white.withValues(alpha: .8),
            fontSize: 13,
            height: 1.5,
          ),
        ),
      ],
    ),
  );

  Widget _sectionHeading(String title, int count) => Padding(
    padding: const EdgeInsets.fromLTRB(2, 12, 2, 9),
    child: Row(
      children: [
        Expanded(
          child: Text(
            title,
            style: const TextStyle(
              color: _navy,
              fontSize: 15,
              fontWeight: FontWeight.w900,
            ),
          ),
        ),
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
          decoration: BoxDecoration(
            color: _mint,
            borderRadius: BorderRadius.circular(20),
          ),
          child: Text(
            '$count',
            style: const TextStyle(
              color: _blue,
              fontSize: 14,
              fontWeight: FontWeight.w900,
            ),
          ),
        ),
      ],
    ),
  );

  Future<void> _downloadDocument(Map<String, dynamic> row) async {
    try {
      await ApiService.downloadMedicalDocument(
        id: (row['id'] as num).toInt(),
        filename: (row['original_name'] ?? row['title'] ?? 'medical-document')
            .toString(),
        mimeType: (row['mime_type'] ?? 'application/octet-stream').toString(),
      );
      if (mounted)
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Medical document saved.')),
        );
    } catch (e) {
      if (mounted)
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))),
        );
    }
  }

  Widget _recordCard(String section, Map<String, dynamic> row) {
    final primary = switch (section) {
      'prescriptions' => row['diagnosis'] ?? 'Prescription #${row['id']}',
      'referrals' => row['pharmacy_name'] ?? 'Pharmacy referral',
      'today' => row['medicine_name'] ?? 'Medication',
      'items' => row['medicine_name'] ?? 'Prescribed medicine',
      'schedules' => row['medicine_name'] ?? 'Reminder',
      'history' => row['medicine_name'] ?? 'Dose record',
      'refills' => row['medicine_name'] ?? 'Refill request',
      'records' => row['title'] ?? row['record_type'] ?? 'Medical record',
      'labs' => row['test_name'] ?? 'Lab request',
      'documents' => row['title'] ?? row['original_name'] ?? 'Medical document',
      'access' => row['full_name'] ?? 'Healthcare professional',
      'institutionAccess' => row['institution_name'] ?? 'Institution access',
      'institutions' => row['name'] ?? 'Healthcare facility',
      'services' => row['name'] ?? 'Healthcare service',
      _ => 'MediHome update',
    }.toString();
    final detail = <String>[
      if (row['medicine_name'] != null)
        [
          row['strength'],
          row['dosage'],
          row['frequency'],
        ].where((v) => v != null && v.toString().isNotEmpty).join(' • '),
      if (row['prescriber_name'] != null)
        'Prescribed by ${row['prescriber_name']}',
      if (row['author_name'] != null) 'Added by ${row['author_name']}',
      if (row['profession'] != null) row['profession'].toString(),
      if (row['institution_name'] != null) row['institution_name'].toString(),
      if (row['address'] != null) row['address'].toString(),
      if (row['status'] != null) 'Status: ${row['status']}',
      if (row['adherence_status'] != null) 'Today: ${row['adherence_status']}',
      if (row['reminder_time'] != null) 'Reminder: ${row['reminder_time']}',
      if (row['result_summary'] != null) row['result_summary'].toString(),
      if (row['clinical_notes'] != null) row['clinical_notes'].toString(),
      if (row['diagnosis'] != null && section != 'prescriptions')
        'Diagnosis: ${row['diagnosis']}',
      if (row['created_at'] != null) row['created_at'].toString(),
    ].where((v) => v.isNotEmpty).toList();
    return Container(
      margin: const EdgeInsets.only(bottom: 9),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(15),
        border: Border.all(color: _line),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            primary,
            style: const TextStyle(
              color: _navy,
              fontSize: 13,
              fontWeight: FontWeight.w900,
            ),
          ),
          if (detail.isNotEmpty) ...[
            const SizedBox(height: 6),
            Text(
              detail.join('\n'),
              style: const TextStyle(color: _muted, fontSize: 13, height: 1.5),
            ),
          ],
          if (section == 'documents')
            Align(
              alignment: Alignment.centerRight,
              child: TextButton.icon(
                onPressed: () => _downloadDocument(row),
                icon: const Icon(Icons.download_rounded),
                label: const Text('Download document'),
              ),
            ),
          if (section == 'prescriptions' &&
              (row['items'] as List? ?? []).isNotEmpty) ...[
            const Divider(height: 18),
            ...(row['items'] as List).map((v) {
              final i = Map<String, dynamic>.from(v as Map);
              return Padding(
                padding: const EdgeInsets.only(bottom: 5),
                child: Text(
                  '${i['medicine_name']} ${i['strength'] ?? ''} — ${i['dosage']}, ${i['frequency']} for ${i['duration']}',
                  style: const TextStyle(
                    color: _blue,
                    fontSize: 13,
                    height: 1.4,
                  ),
                ),
              );
            }),
          ],
        ],
      ),
    );
  }

  Widget _dataCard(String label, dynamic value) => Container(
    margin: const EdgeInsets.only(bottom: 9),
    padding: const EdgeInsets.all(15),
    decoration: BoxDecoration(
      color: Colors.white,
      borderRadius: BorderRadius.circular(14),
      border: Border.all(color: _line),
    ),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          label.toUpperCase(),
          style: const TextStyle(
            color: _muted,
            fontSize: 13,
            fontWeight: FontWeight.w800,
            letterSpacing: .8,
          ),
        ),
        const SizedBox(height: 5),
        Text(
          value?.toString().isNotEmpty == true
              ? value.toString()
              : 'Not provided',
          style: const TextStyle(
            color: _navy,
            fontSize: 13,
            fontWeight: FontWeight.w700,
          ),
        ),
      ],
    ),
  );

  Widget _emptyFeature(String text) => Container(
    margin: const EdgeInsets.only(bottom: 8),
    padding: const EdgeInsets.all(16),
    decoration: BoxDecoration(
      color: Colors.white,
      borderRadius: BorderRadius.circular(14),
    ),
    child: Text(text, style: const TextStyle(color: _muted, fontSize: 13)),
  );

  String _featureDescription(String feature) => switch (feature) {
    'prescriptions' => 'Review prescriptions issued by your verified healthcare professionals and follow the prescribed instructions.',
    'medications' => 'Keep track of prescribed medicines, reminder schedules, dose history and refill requests.',
    'records' => 'Review clinical notes, laboratory results, documents and consent-based access to your records.',
    'facilities' => 'Explore approved hospitals, clinics, dispensaries and the services they provide.',
    _ => 'Your connected healthcare information.',
  };
}

class ProfileSettingsPanel extends StatefulWidget {
  const ProfileSettingsPanel({
    super.key,
    required this.user,
    required this.professional,
    required this.application,
    required this.onUpdated,
    this.onApplicationSubmitted,
    this.onSwitchWorkspace,
  });
  final Map<String, dynamic> user, professional, application;
  final Future<void> Function() onUpdated;
  final VoidCallback? onApplicationSubmitted;
  final ValueChanged<String>? onSwitchWorkspace;
  @override
  State<ProfileSettingsPanel> createState() => _ProfileSettingsPanelState();
}

class _ProfileSettingsPanelState extends State<ProfileSettingsPanel> {
  late final name = TextEditingController(
    text: (widget.user['full_name'] ?? '').toString(),
  );
  late final phone = TextEditingController(
    text: (widget.user['phone'] ?? '').toString(),
  );
  bool saving = false, uploading = false;
  String? photo;
  @override
  void initState() {
    super.initState();
    photo = widget.user['profile_picture']?.toString();
  }

  @override
  void dispose() {
    name.dispose();
    phone.dispose();
    super.dispose();
  }

  Future<void> save() async {
    if (name.text.trim().length < 2 || phone.text.trim().length < 7) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Enter a valid name and phone number.')),
      );
      return;
    }
    setState(() => saving = true);
    try {
      await ApiService.updateProfile(
        fullName: name.text.trim(),
        phone: phone.text.trim(),
      );
      await widget.onUpdated();
      if (mounted)
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Profile updated successfully.')),
        );
    } catch (e) {
      if (mounted)
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))),
        );
    } finally {
      if (mounted) setState(() => saving = false);
    }
  }

  Future<void> uploadPhoto() async {
    setState(() => uploading = true);
    try {
      final value = await ApiService.uploadProfilePhoto();
      if (value.isNotEmpty) {
        setState(() => photo = value);
        await widget.onUpdated();
      }
    } catch (e) {
      if (mounted)
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))),
        );
    } finally {
      if (mounted) setState(() => uploading = false);
    }
  }

  Future<void> passwordDialog() async {
    final current = TextEditingController(),
        next = TextEditingController(),
        confirm = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Change password'),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: current,
                obscureText: true,
                decoration: const InputDecoration(
                  labelText: 'Current password',
                ),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: next,
                obscureText: true,
                decoration: const InputDecoration(
                  labelText: 'New password (10+ characters)',
                ),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: confirm,
                obscureText: true,
                decoration: const InputDecoration(
                  labelText: 'Confirm new password',
                ),
              ),
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Update'),
          ),
        ],
      ),
    );
    if (ok == true) {
      try {
        if (next.text.length < 10 || next.text != confirm.text)
          throw Exception(
            'Passwords must match and contain at least 10 characters.',
          );
        await ApiService.changePassword(
          currentPassword: current.text,
          newPassword: next.text,
        );
        if (mounted)
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text('Password changed successfully.')),
          );
      } catch (e) {
        if (mounted)
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text(e.toString().replaceFirst('Exception: ', '')),
            ),
          );
      }
    }
    current.dispose();
    next.dispose();
    confirm.dispose();
  }

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Container(
        width: double.infinity,
        padding: const EdgeInsets.all(20),
        decoration: BoxDecoration(
          gradient: const LinearGradient(colors: [_navy, Color(0xFF155B61)]),
          borderRadius: BorderRadius.circular(20),
        ),
        child: Column(
          children: [
            FutureBuilder<String>(
              future: ApiService.imageUrl(photo),
              builder: (context, snap) => CircleAvatar(
                radius: 43,
                backgroundColor: _mint,
                backgroundImage: snap.hasData && snap.data!.isNotEmpty
                    ? NetworkImage(
                        snap.data!,
                        headers: const {'ngrok-skip-browser-warning': 'true'},
                      )
                    : null,
                child: snap.hasData && snap.data!.isNotEmpty
                    ? null
                    : Text(
                        name.text.isEmpty
                            ? 'P'
                            : name.text.trim()[0].toUpperCase(),
                        style: const TextStyle(
                          color: _blue,
                          fontSize: 28,
                          fontWeight: FontWeight.w900,
                        ),
                      ),
              ),
            ),
            const SizedBox(height: 12),
            Text(
              name.text,
              style: const TextStyle(
                color: Colors.white,
                fontSize: 18,
                fontWeight: FontWeight.w900,
              ),
            ),
            Text(
              (widget.user['email'] ?? '').toString(),
              style: const TextStyle(color: Color(0xFFD6EAE4), fontSize: 12),
            ),
            const SizedBox(height: 12),
            OutlinedButton.icon(
              onPressed: uploading ? null : uploadPhoto,
              icon: uploading
                  ? const SizedBox(
                      width: 16,
                      height: 16,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    )
                  : const Icon(Icons.photo_camera_outlined),
              label: Text(uploading ? 'Uploading…' : 'Change profile photo'),
              style: OutlinedButton.styleFrom(
                foregroundColor: Colors.white,
                side: const BorderSide(color: Colors.white54),
              ),
            ),
          ],
        ),
      ),
      const SizedBox(height: 18),
      const Text(
        'Personal information',
        style: TextStyle(
          color: _navy,
          fontSize: 16,
          fontWeight: FontWeight.w900,
        ),
      ),
      const SizedBox(height: 10),
      TextField(
        controller: name,
        decoration: const InputDecoration(
          labelText: 'Full name',
          prefixIcon: Icon(Icons.person_outline),
        ),
      ),
      const SizedBox(height: 10),
      TextField(
        controller: phone,
        keyboardType: TextInputType.phone,
        decoration: const InputDecoration(
          labelText: 'Phone number',
          prefixIcon: Icon(Icons.phone_outlined),
        ),
      ),
      const SizedBox(height: 12),
      SizedBox(
        width: double.infinity,
        child: FilledButton(
          onPressed: saving ? null : save,
          child: saving
              ? const CircularProgressIndicator()
              : const Text('Save changes'),
        ),
      ),
      const SizedBox(height: 20),
      const Text(
        'Account security',
        style: TextStyle(
          color: _navy,
          fontSize: 16,
          fontWeight: FontWeight.w900,
        ),
      ),
      const SizedBox(height: 8),
      Card(
        color: Colors.white,
        child: ListTile(
          leading: const Icon(Icons.lock_outline, color: _blue),
          title: const Text('Change password'),
          subtitle: const Text('Update your account password securely'),
          trailing: const Icon(Icons.chevron_right),
          onTap: passwordDialog,
        ),
      ),
      Card(
        color: Colors.white,
        child: ListTile(
          leading: const Icon(Icons.verified_user_outlined, color: _blue),
          title: const Text('Account status'),
          subtitle: Text(
            (widget.user['account_status'] ?? 'Active').toString(),
          ),
        ),
      ),
      Card(
        color: Colors.white,
        child: ListTile(
          leading: const Icon(Icons.email_outlined, color: _blue),
          title: const Text('Email address'),
          subtitle: Text((widget.user['email'] ?? '').toString()),
        ),
      ),
      const SizedBox(height: 18),
      const _NotificationSettingsPanel(),
      const SizedBox(height: 18),
      if (widget.professional['verification_status'] == 'verified')
        Card(
          color: Colors.white,
          child: ListTile(
            leading: const Icon(Icons.medical_services_outlined, color: _teal),
            title: const Text('Professional workspace verified'),
            subtitle: Text(
              (widget.professional['profession'] ?? 'Healthcare professional')
                  .toString(),
            ),
            trailing: FilledButton(
              onPressed: () => widget.onSwitchWorkspace?.call('professional'),
              child: const Text('Switch'),
            ),
          ),
        )
      else if (widget.application['status'] == 'pending' ||
          widget.application['status'] == 'under_review')
        Card(
          color: Colors.white,
          child: ListTile(
            leading: const Icon(Icons.hourglass_top_rounded, color: _blue),
            title: const Text('Professional application under review'),
            subtitle: Text(
              'Status: ${(widget.application['status'] ?? 'pending').toString()}\\nYou can continue using your Patient workspace while verification is in progress.',
            ),
          ),
        )
      else
        _ProfessionalApplicationPanel(
          onSubmitted: widget.onApplicationSubmitted,
        ),
    ],
  );
}

class _NotificationSettingsPanel extends StatefulWidget {
  const _NotificationSettingsPanel();
  @override
  State<_NotificationSettingsPanel> createState() =>
      _NotificationSettingsPanelState();
}

class _NotificationSettingsPanelState
    extends State<_NotificationSettingsPanel> {
  bool email = true, medication = true, loading = true, saving = false;
  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final r = await ApiService.settings();
      if (mounted)
        setState(() {
          email = r['emailNotifications'] == true;
          medication = r['medicationEmail'] == true;
          loading = false;
        });
    } catch (e) {
      if (mounted) setState(() => loading = false);
    }
  }

  Future<void> _save(bool nextEmail, bool nextMedication) async {
    setState(() {
      email = nextEmail;
      medication = nextMedication;
      saving = true;
    });
    try {
      await ApiService.updateSettings(
        emailNotifications: email,
        medicationEmail: medication,
      );
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))),
        );
        await _load();
      }
    } finally {
      if (mounted) setState(() => saving = false);
    }
  }

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.all(14),
    decoration: BoxDecoration(
      color: Colors.white,
      borderRadius: BorderRadius.circular(15),
      border: Border.all(color: _line),
    ),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const Text(
          'Notification settings',
          style: TextStyle(
            color: _navy,
            fontSize: 15,
            fontWeight: FontWeight.w900,
          ),
        ),
        const SizedBox(height: 5),
        const Text(
          'Choose which email updates MediHome sends to you.',
          style: TextStyle(color: _muted, fontSize: 12),
        ),
        if (loading)
          const Padding(
            padding: EdgeInsets.all(12),
            child: Center(child: CircularProgressIndicator(strokeWidth: 2)),
          )
        else ...[
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            value: email,
            onChanged: saving ? null : (v) => _save(v, medication),
            title: const Text('Account and service emails'),
            subtitle: const Text(
              'Appointments, orders and account updates',
              style: TextStyle(fontSize: 12),
            ),
          ),
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            value: medication,
            onChanged: saving ? null : (v) => _save(email, v),
            title: const Text('Medication reminder emails'),
            subtitle: const Text(
              'Email reminders for prescribed medicines',
              style: TextStyle(fontSize: 12),
            ),
          ),
        ],
      ],
    ),
  );
}

class _ProfessionalApplicationPanel extends StatefulWidget {
  const _ProfessionalApplicationPanel({this.onSubmitted});
  final VoidCallback? onSubmitted;
  @override
  State<_ProfessionalApplicationPanel> createState() =>
      _ProfessionalApplicationPanelState();
}

class _ProfessionalApplicationPanelState
    extends State<_ProfessionalApplicationPanel> {
  final profession = TextEditingController(),
      regulator = TextEditingController(),
      registration = TextEditingController(),
      licence = TextEditingController(),
      specialization = TextEditingController(),
      address = TextEditingController();
  bool consent = false, busy = false;
  @override
  void dispose() {
    profession.dispose();
    regulator.dispose();
    registration.dispose();
    licence.dispose();
    specialization.dispose();
    address.dispose();
    super.dispose();
  }

  Future<void> submit() async {
    if (!consent ||
        profession.text.trim().isEmpty ||
        regulator.text.trim().isEmpty ||
        registration.text.trim().length < 3 ||
        licence.text.trim().length < 3 ||
        address.text.trim().length < 5) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text(
            'Complete all required details and confirm the verification consent.',
          ),
        ),
      );
      return;
    }
    setState(() => busy = true);
    try {
      final r = await ApiService.applyAsProfessional(
        profession: profession.text.trim(),
        regulator: regulator.text.trim(),
        registrationNumber: registration.text.trim(),
        licenceNumber: licence.text.trim(),
        specialization: specialization.text.trim(),
        address: address.text.trim(),
      );
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(r['message']?.toString() ?? 'Application submitted.'),
        ),
      );
      widget.onSubmitted?.call();
    } catch (e) {
      if (mounted)
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))),
        );
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.all(16),
    decoration: BoxDecoration(
      color: Colors.white,
      borderRadius: BorderRadius.circular(17),
      border: Border.all(color: _line),
    ),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const Text(
          'Become a healthcare professional',
          style: TextStyle(
            color: _navy,
            fontSize: 16,
            fontWeight: FontWeight.w900,
          ),
        ),
        const SizedBox(height: 6),
        const Text(
          'Apply using your real professional credentials. MediHome will verify your documents before enabling clinical tools.',
          style: TextStyle(color: _muted, fontSize: 12, height: 1.5),
        ),
        const SizedBox(height: 13),
        TextField(
          controller: profession,
          decoration: const InputDecoration(
            labelText: 'Profession (e.g. Nurse, Doctor)',
          ),
        ),
        const SizedBox(height: 9),
        TextField(
          controller: regulator,
          decoration: const InputDecoration(
            labelText: 'Regulatory body (e.g. NCK, KMPDC)',
          ),
        ),
        const SizedBox(height: 9),
        TextField(
          controller: registration,
          decoration: const InputDecoration(labelText: 'Registration number'),
        ),
        const SizedBox(height: 9),
        TextField(
          controller: licence,
          decoration: const InputDecoration(labelText: 'Licence number'),
        ),
        const SizedBox(height: 9),
        TextField(
          controller: specialization,
          decoration: const InputDecoration(
            labelText: 'Specialization (optional)',
          ),
        ),
        const SizedBox(height: 9),
        TextField(
          controller: address,
          maxLines: 2,
          decoration: const InputDecoration(
            labelText: 'Work / practice address',
          ),
        ),
        const SizedBox(height: 8),
        CheckboxListTile(
          contentPadding: EdgeInsets.zero,
          value: consent,
          onChanged: busy ? null : (v) => setState(() => consent = v == true),
          controlAffinity: ListTileControlAffinity.leading,
          title: const Text(
            'I confirm that these details and documents are genuine and consent to verification.',
            style: TextStyle(fontSize: 12, height: 1.4),
          ),
        ),
        const SizedBox(height: 8),
        SizedBox(
          width: double.infinity,
          child: FilledButton.icon(
            onPressed: busy ? null : submit,
            icon: busy
                ? const SizedBox(
                    width: 16,
                    height: 16,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  )
                : const Icon(Icons.upload_file_rounded),
            label: Text(
              busy ? 'Submitting…' : 'Choose licence & submit application',
            ),
          ),
        ),
      ],
    ),
  );
}

class MedicalDocumentUploadPanel extends StatefulWidget {
  const MedicalDocumentUploadPanel({super.key, required this.onUploaded});
  final Future<void> Function() onUploaded;
  @override
  State<MedicalDocumentUploadPanel> createState() =>
      _MedicalDocumentUploadPanelState();
}

class _MedicalDocumentUploadPanelState
    extends State<MedicalDocumentUploadPanel> {
  final title = TextEditingController();
  String category = 'other';
  bool busy = false;
  @override
  void dispose() {
    title.dispose();
    super.dispose();
  }

  Future<void> upload() async {
    if (title.text.trim().length < 2) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Enter a title for this medical document.'),
        ),
      );
      return;
    }
    setState(() => busy = true);
    try {
      final r = await ApiService.uploadMedicalDocument(
        title: title.text.trim(),
        category: category,
      );
      title.clear();
      await widget.onUploaded();
      if (mounted)
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(r['message']?.toString() ?? 'Document uploaded.'),
          ),
        );
    } catch (e) {
      if (mounted)
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))),
        );
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => Container(
    margin: const EdgeInsets.only(top: 18),
    padding: const EdgeInsets.all(15),
    decoration: BoxDecoration(
      color: Colors.white,
      borderRadius: BorderRadius.circular(16),
      border: Border.all(color: _line),
    ),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const Text(
          'Add your medical document',
          style: TextStyle(
            color: _navy,
            fontSize: 15,
            fontWeight: FontWeight.w900,
          ),
        ),
        const SizedBox(height: 5),
        const Text(
          'Upload your own reports, referrals, discharge summaries or other medical documents. PDF, JPG and PNG up to 10 MB.',
          style: TextStyle(color: _muted, fontSize: 12, height: 1.45),
        ),
        const SizedBox(height: 12),
        TextField(
          controller: title,
          decoration: const InputDecoration(labelText: 'Document title'),
        ),
        const SizedBox(height: 9),
        DropdownButtonFormField<String>(
          initialValue: category,
          decoration: const InputDecoration(labelText: 'Document category'),
          items: const [
            DropdownMenuItem(
              value: 'lab_report',
              child: Text('Laboratory report'),
            ),
            DropdownMenuItem(
              value: 'prescription',
              child: Text('Prescription'),
            ),
            DropdownMenuItem(
              value: 'discharge_summary',
              child: Text('Discharge summary'),
            ),
            DropdownMenuItem(value: 'referral', child: Text('Referral')),
            DropdownMenuItem(value: 'imaging', child: Text('Imaging')),
            DropdownMenuItem(value: 'other', child: Text('Other')),
          ],
          onChanged: busy
              ? null
              : (v) => setState(() => category = v ?? 'other'),
        ),
        const SizedBox(height: 10),
        SizedBox(
          width: double.infinity,
          child: FilledButton.icon(
            onPressed: busy ? null : upload,
            icon: busy
                ? const SizedBox(
                    width: 16,
                    height: 16,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  )
                : const Icon(Icons.upload_file_rounded),
            label: Text(busy ? 'Uploading…' : 'Choose file & upload'),
          ),
        ),
      ],
    ),
  );
}

class _RecordAccessPanel extends StatefulWidget {
  const _RecordAccessPanel({required this.access, required this.onChanged});
  final List<Map<String, dynamic>> access;
  final Future<void> Function() onChanged;
  @override
  State<_RecordAccessPanel> createState() => _RecordAccessPanelState();
}

class _RecordAccessPanelState extends State<_RecordAccessPanel> {
  final email = TextEditingController();
  bool busy = false;
  @override
  void dispose() {
    email.dispose();
    super.dispose();
  }

  Future<void> grant() async {
    if (!email.text.contains('@')) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Enter the verified professional’s email address.'),
        ),
      );
      return;
    }
    setState(() => busy = true);
    try {
      final r = await ApiService.shareRecords(email.text.trim());
      email.clear();
      await widget.onChanged();
      if (mounted)
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(r['message']?.toString() ?? 'Access granted.'),
          ),
        );
    } catch (e) {
      if (mounted)
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))),
        );
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> revoke(int id) async {
    setState(() => busy = true);
    try {
      await ApiService.revokeRecordsAccess(id);
      await widget.onChanged();
    } catch (e) {
      if (mounted)
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))),
        );
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => Container(
    margin: const EdgeInsets.only(top: 18),
    padding: const EdgeInsets.all(15),
    decoration: BoxDecoration(
      color: Colors.white,
      borderRadius: BorderRadius.circular(16),
      border: Border.all(color: _line),
    ),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const Text(
          'Manage professional access',
          style: TextStyle(
            color: _navy,
            fontSize: 15,
            fontWeight: FontWeight.w900,
          ),
        ),
        const SizedBox(height: 5),
        const Text(
          'Grant a verified professional access to your medical records for 90 days. You can revoke access at any time.',
          style: TextStyle(color: _muted, fontSize: 12, height: 1.45),
        ),
        const SizedBox(height: 12),
        TextField(
          controller: email,
          keyboardType: TextInputType.emailAddress,
          decoration: const InputDecoration(
            labelText: 'Professional email',
            prefixIcon: Icon(Icons.mail_outline),
          ),
        ),
        const SizedBox(height: 9),
        SizedBox(
          width: double.infinity,
          child: FilledButton.icon(
            onPressed: busy ? null : grant,
            icon: const Icon(Icons.lock_open_rounded),
            label: const Text('Grant access'),
          ),
        ),
        if (widget.access.isNotEmpty) ...[
          const Divider(height: 24),
          const Text(
            'Currently authorised',
            style: TextStyle(fontWeight: FontWeight.w800, color: _navy),
          ),
          ...widget.access.map(
            (p) => ListTile(
              contentPadding: EdgeInsets.zero,
              title: Text(
                (p['full_name'] ?? 'Professional').toString(),
                style: const TextStyle(fontWeight: FontWeight.w800),
              ),
              subtitle: Text(
                '${p['email'] ?? ''}\\nExpires: ${p['expires_at'] ?? '—'}',
              ),
              isThreeLine: true,
              trailing: TextButton(
                onPressed: busy
                    ? null
                    : () => revoke((p['provider_user_id'] as num).toInt()),
                child: const Text(
                  'Revoke',
                  style: TextStyle(color: Colors.red),
                ),
              ),
            ),
          ),
        ],
      ],
    ),
  );
}

class _ErrorCard extends StatelessWidget {
  const _ErrorCard({required this.message, required this.retry});
  final String message;
  final Future<void> Function() retry;
  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.all(15),
    decoration: BoxDecoration(
      color: Colors.white,
      borderRadius: BorderRadius.circular(16),
    ),
    child: Column(
      children: [
        Text(
          message,
          textAlign: TextAlign.center,
          style: const TextStyle(color: _muted, fontSize: 14),
        ),
        TextButton(onPressed: retry, child: const Text('Try again')),
      ],
    ),
  );
}

String _pretty(String value) => value
    .replaceAllMapped(RegExp(r'([A-Z])'), (m) => ' ' + m[1]!)
    .replaceFirst(value[0], value[0].toUpperCase());

void _showProfile(BuildContext context, String name) {
  showModalBottomSheet<void>(
    context: context,
    showDragHandle: true,
    backgroundColor: Colors.white,
    builder: (context) => Padding(
      padding: const EdgeInsets.fromLTRB(22, 8, 22, 28),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text(
            'Your account',
            style: TextStyle(
              color: _navy,
              fontSize: 20,
              fontWeight: FontWeight.w900,
            ),
          ),
          const SizedBox(height: 12),
          ListTile(
            contentPadding: EdgeInsets.zero,
            leading: const CircleAvatar(
              backgroundColor: _mint,
              child: Icon(Icons.person_outline, color: _blue),
            ),
            title: Text(
              name,
              style: const TextStyle(fontWeight: FontWeight.w800),
            ),
            subtitle: const Text('MediHome account'),
          ),
          const Divider(color: _line),
          const ListTile(
            contentPadding: EdgeInsets.zero,
            leading: Icon(Icons.verified_user_outlined, color: _teal),
            title: Text('Secure account access'),
            subtitle: Text('Your sign-in session is protected on this device.'),
          ),
          const SizedBox(height: 8),
          SizedBox(
            width: double.infinity,
            child: OutlinedButton.icon(
              onPressed: () async {
                await ApiService.logout();
                if (context.mounted) {
                  Navigator.of(context)
                      .pushNamedAndRemoveUntil('/login', (route) => false);
                }
              },
              icon: const Icon(Icons.logout_rounded),
              label: const Text('Sign out'),
            ),
          ),
        ],
      ),
    ),
  );
}
