

string s;
int n= s.size();

if(n<2) return s;
int left =0;
int right =n-1;
string pal;
while(left<=right){
if(s[left]!=s[right]){
right--;
}
else {
pal.push_back(s[left]);
left++;
right--;}
}
int b=pal.size();
for(int i=b-2;i>=0;i--){
    pal.push_back(pal[i]);
}
return pal;