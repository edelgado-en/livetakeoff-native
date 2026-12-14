import json, os, subprocess, tempfile
from pathlib import Path
from unittest.mock import patch
from django.test import LiveServerTestCase
from django.contrib.auth.models import User, Group
from django.core.files.storage import FileSystemStorage
from django.utils import timezone
from rest_framework_simplejwt.tokens import RefreshToken
from api.models import AircraftType, Airport, FBO, Customer, Job, JobPhotos, JobStatusActivity, UserProfile

class NativePhotoQueueAPI(LiveServerTestCase):
    def test_native_queue_contract_across_roles_and_response_loss(self):
        directory=tempfile.TemporaryDirectory(prefix='lto-native-photo-proof-')
        self.addCleanup(directory.cleanup)
        with patch.object(JobPhotos._meta.get_field('image'), 'storage', FileSystemStorage(location=directory.name)), patch('api.job_photo_uploads.notify_portside_job_changed') as notify:
            customer=Customer.objects.create(name='Fictional native photo customer')
            aircraft=AircraftType.objects.create(name='Fictional native photo aircraft')
            airport=Airport.objects.create(initials='TST',name='Fictional airport')
            fbo=FBO.objects.create(name='Fictional FBO')
            cases=[]
            for role in ['admin','pm','coordinator','mixed','customer','unrelated']:
                user=User.objects.create_user(username='native-photo-'+role,is_staff=role=='admin')
                UserProfile.objects.create(user=user,customer=customer if role=='customer' else None)
                user.last_login=timezone.now();user.save(update_fields=['last_login'])
                for group in ({'pm':['Project Managers'],'coordinator':['Internal Coordinators'],'mixed':['Internal Coordinators','Project Managers']}.get(role,[])):
                    user.groups.add(Group.objects.get_or_create(name=group)[0])
                job=Job.objects.create(customer=customer,tailNumber='NQA'+str(user.id),status='W',origin='P',aircraftType=aircraft,airport=airport,fbo=fbo)
                cases.append({'role':role,'jobId':job.pk,'owner':str(user.pk),'token':str(RefreshToken.for_user(user).access_token)})
            fixture=os.path.join(directory.name,'fixture.json')
            with open(fixture,'w') as out:json.dump({'url':self.live_server_url+'/api','cases':cases},out)
            result=subprocess.run(['node','tests/photo-queue.integration.cjs',fixture],cwd=str(Path(__file__).resolve().parents[1]),text=True,capture_output=True,timeout=120)
            self.assertEqual(result.returncode,0,result.stdout+'\n'+result.stderr)
            print(result.stdout)
            for case in cases:
                count=0 if case['role']=='unrelated' else 16
                self.assertEqual(JobPhotos.objects.filter(job_id=case['jobId']).count(),count,case['role'])
                self.assertEqual(JobStatusActivity.objects.filter(job_id=case['jobId'],activity_type='U').count(),int(count>0))
                if count:
                    self.assertEqual(set(JobPhotos.objects.filter(job_id=case['jobId']).values_list('taken_at',flat=True)),{'2026-12-08T09:15:00'})
            self.assertEqual(notify.call_count,5)
