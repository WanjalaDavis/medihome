import 'package:flutter/material.dart';

import 'api_service.dart';

const _navy = Color(0xFF10243A);
const _teal = Color(0xFF176B70);
const _muted = Color(0xFF75858D);

class ProfessionalInstitutionsScreen extends StatefulWidget {
  const ProfessionalInstitutionsScreen({super.key});
  @override
  State<ProfessionalInstitutionsScreen> createState() =>
      _ProfessionalInstitutionsScreenState();
}

class _ProfessionalInstitutionsScreenState
    extends State<ProfessionalInstitutionsScreen> {
  bool loading = true, busy = false;
  String? error;
  List<Map<String, dynamic>> institutions = [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      loading = true;
      error = null;
    });
    try {
      final result = await ApiService.professionalInstitutions();
      institutions = List<Map<String, dynamic>>.from(
        result['institutions'] ?? [],
      );
    } catch (e) {
      error = e.toString().replaceFirst('Exception: ', '');
    }
    if (mounted) setState(() => loading = false);
  }

  Future<void> _apply(Map<String, dynamic> institution) async {
    final registration = TextEditingController();
    final regulator = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text('Apply to join ${institution['name']}'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: registration,
              decoration: const InputDecoration(
                labelText: 'Professional registration number',
              ),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: regulator,
              decoration: const InputDecoration(
                labelText: 'Regulator (e.g. Nursing Council of Kenya)',
              ),
            ),
            const SizedBox(height: 10),
            const Text(
              'You will be asked to attach a PDF, JPG or PNG supporting credential.',
              style: TextStyle(fontSize: 12, color: _muted),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Continue'),
          ),
        ],
      ),
    );
    if (ok != true) return;
    try {
      setState(() => busy = true);
      await ApiService.applyToInstitution(
        institutionId: (institution['id'] as num).toInt(),
        registrationNumber: registration.text.trim(),
        regulator: regulator.text.trim(),
      );
      if (mounted)
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Application submitted to the institution.'),
          ),
        );
      await _load();
    } catch (e) {
      if (mounted)
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))),
        );
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> _respond(Map<String, dynamic> item, String decision) async {
    try {
      setState(() => busy = true);
      await ApiService.respondToInstitutionInvite(
        (item['id'] as num).toInt(),
        decision,
      );
      await _load();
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
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: const Color(0xFFF5F8F7),
    appBar: AppBar(
      title: const Text('Institutions'),
      backgroundColor: Colors.white,
      foregroundColor: _navy,
    ),
    body: loading
        ? const Center(child: CircularProgressIndicator(color: _teal))
        : error != null
        ? Center(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(error!, textAlign: TextAlign.center),
                TextButton(onPressed: _load, child: const Text('Retry')),
              ],
            ),
          )
        : RefreshIndicator(
            onRefresh: _load,
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: [
                const Text(
                  'Your institution membership',
                  style: TextStyle(
                    fontSize: 20,
                    fontWeight: FontWeight.w900,
                    color: _navy,
                  ),
                ),
                const SizedBox(height: 5),
                const Text(
                  'See where you work, respond to invitations, or apply to join an approved facility.',
                  style: TextStyle(color: _muted, fontSize: 12),
                ),
                const SizedBox(height: 14),
                if (institutions.isEmpty)
                  const Card(
                    child: Padding(
                      padding: EdgeInsets.all(18),
                      child: Text(
                        'No approved institutions are currently listed.',
                      ),
                    ),
                  ),
                ...institutions.map((item) {
                  final status = (item['membership_status'] ?? '').toString();
                  final invited = status == 'invited';
                  final member = status == 'approved';
                  final pending = status == 'pending';
                  final address = (item['address'] ?? '').toString();
                  return Card(
                    color: Colors.white,
                    elevation: 0,
                    margin: const EdgeInsets.only(bottom: 10),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(16),
                      side: const BorderSide(color: Color(0xFFE5ECE9)),
                    ),
                    child: Padding(
                      padding: const EdgeInsets.all(14),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              const CircleAvatar(
                                backgroundColor: Color(0xFFE7F5F0),
                                child: Icon(
                                  Icons.local_hospital_outlined,
                                  color: _teal,
                                ),
                              ),
                              const SizedBox(width: 10),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      (item['name'] ?? 'Institution')
                                          .toString(),
                                      style: const TextStyle(
                                        fontWeight: FontWeight.w900,
                                        color: _navy,
                                      ),
                                    ),
                                    Text(
                                      '${item['institution_type'] ?? 'Healthcare facility'}${address.isEmpty ? '' : ' • $address'}',
                                      style: const TextStyle(
                                        fontSize: 11,
                                        color: _muted,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 10),
                          if (member)
                            const Text(
                              'You are an approved member of this institution.',
                              style: TextStyle(
                                color: _teal,
                                fontWeight: FontWeight.w700,
                                fontSize: 12,
                              ),
                            )
                          else if (pending)
                            const Text(
                              'Application submitted — waiting for the institution administrator to review it.',
                              style: TextStyle(color: _muted, fontSize: 12),
                            )
                          else if (invited)
                            const Text(
                              'This institution has invited you to join.',
                              style: TextStyle(color: _teal, fontSize: 12),
                            )
                          else if (status == 'rejected')
                            Text(
                              'Previous application declined. You may apply again.',
                              style: TextStyle(
                                color: Colors.red.shade700,
                                fontSize: 12,
                              ),
                            )
                          else
                            const Text(
                              'Not a member yet.',
                              style: TextStyle(color: _muted, fontSize: 12),
                            ),
                          const SizedBox(height: 8),
                          if (invited)
                            Row(
                              children: [
                                Expanded(
                                  child: OutlinedButton(
                                    onPressed: busy
                                        ? null
                                        : () => _respond(item, 'decline'),
                                    child: const Text('Decline'),
                                  ),
                                ),
                                const SizedBox(width: 8),
                                Expanded(
                                  child: FilledButton(
                                    onPressed: busy
                                        ? null
                                        : () => _respond(item, 'accept'),
                                    child: const Text('Accept invitation'),
                                  ),
                                ),
                              ],
                            )
                          else if (!member && !pending && status != 'suspended')
                            SizedBox(
                              width: double.infinity,
                              child: OutlinedButton(
                                onPressed: busy ? null : () => _apply(item),
                                child: const Text('Apply to join'),
                              ),
                            ),
                        ],
                      ),
                    ),
                  );
                }),
                if (busy)
                  const Padding(
                    padding: EdgeInsets.all(12),
                    child: Center(
                      child: CircularProgressIndicator(color: _teal),
                    ),
                  ),
              ],
            ),
          ),
  );
}
