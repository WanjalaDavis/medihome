import 'package:flutter_test/flutter_test.dart';
import 'package:medihome_mobile/main.dart';

void main() {
  testWidgets('MediHome splash transitions into login', (tester) async {
    await tester.pumpWidget(const MediHomeApp());
    await tester.pump(const Duration(milliseconds: 1300));
    expect(find.text('DEDICATED TO YOUR WELLNESS'), findsOneWidget);
    await tester.pump(const Duration(milliseconds: 1700));
    await tester.pump(const Duration(milliseconds: 900));
    expect(find.text('Welcome back'), findsOneWidget);
    expect(find.text('Login'), findsOneWidget);
  });
}
